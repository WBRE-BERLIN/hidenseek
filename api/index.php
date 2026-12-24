<?php
// Hide+Seek Berlin backend. One file, PHP 8.1+, MariaDB/MySQL or SQLite (fallback).
// All calls: POST /api/?a=<action> with a JSON body (uploads use multipart).
declare(strict_types=1);

$CFG = [
    'db' => null,            // ['dsn' => 'mysql:host=localhost;dbname=...;charset=utf8mb4', 'user' => '', 'pass' => '']
    'anthropic_key' => '',   // for "Test my hiding spot" (Claude plays the seeker)
    'ai_model' => 'claude-opus-5-5',
    'ai_max_turns' => 150,   // per game
    'ai_max_per_day' => 600, // all games together: protects your API budget, the site is public
    'push_subject' => 'mailto:admin@example.com',
    'max_upload_mb' => 12,
];
if (is_file(__DIR__ . '/config.php')) { $CFG = array_merge($CFG, require __DIR__ . '/config.php'); }

header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');
function out($data, int $code = 200): never { http_response_code($code); echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES); exit; }
function fail(string $msg, int $code = 400): never { out(['error' => $msg], $code); }
set_exception_handler(function (Throwable $e) { error_log('hidenseek: ' . $e); fail('Server error', 500); });

// ---- database ---------------------------------------------------------------
function db(): PDO {
    static $pdo = null; global $CFG;
    if ($pdo) return $pdo;
    if ($CFG['db']) {
        $pdo = new PDO($CFG['db']['dsn'], $CFG['db']['user'] ?? null, $CFG['db']['pass'] ?? null);
    } else {
        $dir = __DIR__ . '/data'; if (!is_dir($dir)) mkdir($dir, 0700, true);
        $pdo = new PDO('sqlite:' . $dir . '/hidenseek.sqlite');
        $pdo->exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=4000;');
    }
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    $pdo->setAttribute(PDO::ATTR_DEFAULT_FETCH_MODE, PDO::FETCH_ASSOC);
    $my = isMy($pdo); $ai = $my ? 'BIGINT AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
    $txt = $my ? 'MEDIUMTEXT' : 'TEXT'; $tail = $my ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4' : '';
    try { $pdo->query('SELECT v FROM hs_kv WHERE k = \'schema\'')->fetch(); }
    catch (PDOException $e) {
        $pdo->exec("CREATE TABLE IF NOT EXISTS hs_kv (k VARCHAR(40) PRIMARY KEY, v $txt)$tail");
        $pdo->exec("CREATE TABLE IF NOT EXISTS hs_games (id $ai, sk VARCHAR(16) NOT NULL UNIQUE, hk VARCHAR(16) NOT NULL UNIQUE, cfg $txt, created BIGINT, ai_turns INT DEFAULT 0)$tail");
        $pdo->exec("CREATE TABLE IF NOT EXISTS hs_events (id $ai, game BIGINT NOT NULL, uid VARCHAR(40) NOT NULL UNIQUE, ts BIGINT, type VARCHAR(16), vis CHAR(1), role CHAR(1), pid VARCHAR(24), data $txt)$tail");
        $pdo->exec('CREATE INDEX hs_ev_game ON hs_events (game, id)');
        $pdo->exec("CREATE TABLE IF NOT EXISTS hs_pos (game BIGINT NOT NULL, pid VARCHAR(24) NOT NULL, name VARCHAR(40), role CHAR(1), la DOUBLE, lo DOUBLE, acc DOUBLE, src VARCHAR(8), ts BIGINT, PRIMARY KEY (game, pid))$tail");
        $pdo->exec("CREATE TABLE IF NOT EXISTS hs_subs (game BIGINT NOT NULL, pid VARCHAR(24) NOT NULL, role CHAR(1), endpoint VARCHAR(700), PRIMARY KEY (game, pid))$tail");
        $pdo->exec("REPLACE INTO hs_kv (k, v) VALUES ('schema', '1')");
    }
    return $pdo;
}
function isMy(PDO $pdo): bool { return $pdo->getAttribute(PDO::ATTR_DRIVER_NAME) === 'mysql'; }
function q(string $sql, array $args = []): PDOStatement { $st = db()->prepare($sql); $st->execute($args); return $st; }
function nowMs(): int { return (int) round(microtime(true) * 1000); }
function code(int $n = 8): string { $a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; $s = ''; for ($i = 0; $i < $n; $i++) $s .= $a[random_int(0, 31)]; return $s; }
function body(): array { $j = json_decode(file_get_contents('php://input') ?: '{}', true); return is_array($j) ? $j : []; }
function str($v, int $max): string { return mb_substr(is_scalar($v) ? (string) $v : '', 0, $max); }

// Find game + role from a join code. Seekers and hiders have different codes.
function game(string $code): array {
    $code = strtoupper(preg_replace('/[^A-Za-z0-9]/', '', $code));
    if (strlen($code) < 6) fail('Unknown game code', 404);
    $g = q('SELECT * FROM hs_games WHERE sk = ? OR hk = ?', [$code, $code])->fetch();
    if (!$g) fail('Unknown game code', 404);
    $g['role'] = hash_equals($g['hk'], $code) ? 'h' : 's';
    $g['cfg'] = json_decode($g['cfg'] ?: '{}', true) ?: [];
    return $g;
}

// ---- web push (VAPID, no payload: the service worker fetches the text itself) --
function b64u(string $s): string { return rtrim(strtr(base64_encode($s), '+/', '-_'), '='); }
function vapid(): array {
    $row = q("SELECT v FROM hs_kv WHERE k = 'vapid'")->fetch();
    if (!$row) {
        $key = openssl_pkey_new(['curve_name' => 'prime256v1', 'private_key_type' => OPENSSL_KEYTYPE_EC]);
        if (!$key) return ['pem' => null, 'pub' => null];
        openssl_pkey_export($key, $pem);
        q("REPLACE INTO hs_kv (k, v) VALUES ('vapid', ?)", [$pem]);
    } else { $pem = $row['v']; }
    $d = openssl_pkey_get_details(openssl_pkey_get_private($pem));
    $pub = "\x04" . str_pad($d['ec']['x'], 32, "\0", STR_PAD_LEFT) . str_pad($d['ec']['y'], 32, "\0", STR_PAD_LEFT);
    return ['pem' => $pem, 'pub' => b64u($pub)];
}
function vapidJwt(string $pem, string $aud, string $sub): string {
    $in = b64u('{"typ":"JWT","alg":"ES256"}') . '.' . b64u(json_encode(['aud' => $aud, 'exp' => time() + 43200, 'sub' => $sub], JSON_UNESCAPED_SLASHES));
    openssl_sign($in, $der, $pem, OPENSSL_ALGO_SHA256);
    // DER (SEQUENCE of two INTEGERs) -> raw r||s
    $o = 2; if (ord($der[1]) & 0x80) $o += ord($der[1]) & 0x7f;
    $rl = ord($der[$o + 1]); $r = substr($der, $o + 2, $rl); $o += 2 + $rl;
    $sl = ord($der[$o + 1]); $s = substr($der, $o + 2, $sl);
    $fix = fn($x) => str_pad(ltrim($x, "\0"), 32, "\0", STR_PAD_LEFT);
    return $in . '.' . b64u($fix($r) . $fix($s));
}
function pushNotify(int $game, string $fromPid, array $roles): void {
    global $CFG;
    if (!function_exists('curl_multi_init')) return;
    $subs = q('SELECT * FROM hs_subs WHERE game = ? AND pid <> ?', [$game, $fromPid])->fetchAll();
    $subs = array_filter($subs, fn($s) => in_array($s['role'], $roles, true));
    if (!$subs) return;
    $v = vapid(); if (!$v['pem']) return;
    $mh = curl_multi_init(); $hs = [];
    foreach ($subs as $s) {
        $u = parse_url($s['endpoint']); if (($u['scheme'] ?? '') !== 'https') continue;
        $jwt = vapidJwt($v['pem'], 'https://' . $u['host'], $CFG['push_subject']);
        $ch = curl_init($s['endpoint']);
        curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => '', CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 4,
            CURLOPT_HTTPHEADER => ['TTL: 900', 'Urgency: high', 'Content-Length: 0', "Authorization: vapid t=$jwt, k={$v['pub']}"]]);
        curl_multi_add_handle($mh, $ch); $hs[] = [$ch, $s];
    }
    do { $st = curl_multi_exec($mh, $run); if ($run) curl_multi_select($mh, 1.0); } while ($run && $st === CURLM_OK);
    foreach ($hs as [$ch, $s]) {
        $c = curl_getinfo($ch, CURLINFO_HTTP_CODE);
        if ($c === 404 || $c === 410) q('DELETE FROM hs_subs WHERE game = ? AND pid = ?', [$game, $s['pid']]);
        curl_multi_remove_handle($mh, $ch);
    }
    curl_multi_close($mh);
}

// ---- actions --------------------------------------------------------------------
$a = $_GET['a'] ?? '';

if ($a === 'ping') out(['ok' => true, 'now' => nowMs(), 'ai' => $CFG['anthropic_key'] !== '' && is_file(__DIR__ . '/vendor/autoload.php'), 'vapid' => vapid()['pub']]);

if ($a === 'create') {
    $b = body();
    $cfg = [
        'name' => str($b['name'] ?? 'Hide+Seek', 40), 'size' => in_array($b['size'] ?? '', ['S', 'M', 'L'], true) ? $b['size'] : 'M',
        'types' => preg_replace('/[^USRT]/', '', str($b['types'] ?? 'USRT', 4)) ?: 'USRT',
        'area' => ($b['area'] ?? '') === 'region' ? 'region' : 'berlin', 'ai' => !empty($b['ai']),
        'aimode' => ($b['aimode'] ?? '') === 'hider' ? 'hider' : 'seeker',
        'hide' => max(1, min(600, (int) ($b['hide'] ?? 0))) ?: null,
    ];
    for ($i = 0; $i < 5; $i++) {
        try { $sk = code(); $hk = code(); q('INSERT INTO hs_games (sk, hk, cfg, created) VALUES (?, ?, ?, ?)', [$sk, $hk, json_encode($cfg), nowMs()]); out(['sk' => $sk, 'hk' => $hk, 'cfg' => $cfg]); }
        catch (PDOException $e) { /* code collision: retry */ }
    }
    fail('Could not create game', 500);
}

// One round trip: push my events + position, pull everything new.
if ($a === 'sync') {
    $b = body(); $g = game(str($b['code'] ?? '', 20)); $gid = (int) $g['id']; $role = $g['role'];
    $pid = preg_replace('/[^A-Za-z0-9]/', '', str($b['pid'] ?? '', 24)); if ($pid === '') fail('pid missing');
    // The hider side belongs to the first phone that opens it. Later phones need the hider's OK,
    // and a phone that has played as seeker in this game can never open it.
    $hjoined = false;
    if (empty($g['cfg']['ai'])) {
        $row = q('SELECT v FROM hs_kv WHERE k = ?', ["hseat:$gid"])->fetch();
        $seat = ($row ? json_decode($row['v'], true) : null) ?: []; $seat += ['pids' => [], 'open' => false];
        if ($role === 'h' && !in_array($pid, $seat['pids'], true)) {
            if (q('SELECT 1 FROM hs_pos WHERE game = ? AND pid = ?', [$gid, $pid])->fetch()) fail('This phone is a seeker in this game, so it cannot open the hider side.', 403);
            if ($seat['pids'] && !$seat['open']) fail('The hider side of this game is already taken. The hider can add your phone under More.', 403);
            $seat['pids'][] = $pid; $seat['open'] = false;
            q('REPLACE INTO hs_kv (k, v) VALUES (?, ?)', ["hseat:$gid", json_encode($seat)]);
        }
        $hjoined = (bool) $seat['pids'];
    }
    $notify = [];
    foreach (array_slice($b['events'] ?? [], 0, 50) as $e) {
        $uid = preg_replace('/[^A-Za-z0-9_-]/', '', str($e['uid'] ?? '', 40)); if ($uid === '') continue;
        $vis = in_array($e['vis'] ?? 'a', ['a', 's', 'h'], true) ? ($e['vis'] ?? 'a') : 'a';
        if ($vis !== 'a' && $vis !== $role) $vis = $role; // you can only whisper to your own side
        $data = json_encode($e['data'] ?? new stdClass(), JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        if (strlen($data) > 60000) continue;
        $ins = isMy(db()) ? 'INSERT IGNORE' : 'INSERT OR IGNORE';
        $st = q("$ins INTO hs_events (game, uid, ts, type, vis, role, pid, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            [$gid, $uid, nowMs(), str($e['type'] ?? '', 16), $vis, $role, $pid, $data]);
        if ($st->rowCount() && !empty($e['data']['n']) && $vis === 'a') $notify[$role === 's' ? 'h' : 's'] = true;
        if ($st->rowCount() && ($e['type'] ?? '') === 'chat') { $notify['s'] = true; $notify['h'] = true; }
    }
    // Only seekers publish a position. The hider's location never leaves the hider's phone.
    $p = $b['pos'] ?? null;
    if ($role === 's' && is_array($p) && is_numeric($p['la'] ?? null) && is_numeric($p['lo'] ?? null)) {
        q('REPLACE INTO hs_pos (game, pid, name, role, la, lo, acc, src, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [$gid, $pid, str($b['name'] ?? '', 40), $role, (float) $p['la'], (float) $p['lo'], (float) ($p['acc'] ?? 0), str($p['src'] ?? 'gps', 8), (int) ($p['ts'] ?? nowMs())]);
    }
    $since = (int) ($b['since'] ?? 0);
    $rows = q("SELECT id, uid, ts, type, role, pid, data FROM hs_events WHERE game = ? AND id > ? AND (vis = 'a' OR vis = ?) ORDER BY id LIMIT 500", [$gid, $since, $role])->fetchAll();
    foreach ($rows as &$r) { $r['id'] = (int) $r['id']; $r['ts'] = (int) $r['ts']; $r['data'] = json_decode($r['data'], true); }
    $pos = q("SELECT pid, name, la, lo, acc, src, ts FROM hs_pos WHERE game = ? AND role = 's' AND ts > ?", [$gid, nowMs() - 6 * 3600 * 1000])->fetchAll();
    foreach ($pos as &$x) { foreach (['la', 'lo', 'acc'] as $k) $x[$k] = (float) $x[$k]; $x['ts'] = (int) $x['ts']; }
    if ($notify) {
        // answer first, then push (do not make the sender wait for Apple/Google)
        $resp = json_encode(['role' => $role, 'cfg' => $g['cfg'], 'events' => $rows, 'pos' => $pos, 'now' => nowMs(), 'hjoined' => $hjoined], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        header('Content-Length: ' . strlen($resp)); echo $resp;
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); else { @ob_end_flush(); flush(); }
        pushNotify($gid, $pid, array_keys($notify)); exit;
    }
    out(['role' => $role, 'cfg' => $g['cfg'], 'events' => $rows, 'pos' => $pos, 'now' => nowMs(), 'hjoined' => $hjoined]);
}

// Latest thing worth a notification (called by the service worker after a push).
if ($a === 'peek') {
    $b = body(); $g = game(str($b['code'] ?? '', 20));
    $rows = q("SELECT data, pid FROM hs_events WHERE game = ? AND ts > ? AND (vis = 'a' OR vis = ?) ORDER BY id DESC LIMIT 8", [(int) $g['id'], nowMs() - 600000, $g['role']])->fetchAll();
    foreach ($rows as $r) { $d = json_decode($r['data'], true); if ($r['pid'] !== ($b['pid'] ?? '') && !empty($d['n'])) out(['title' => $g['cfg']['name'] ?? 'Hide+Seek', 'body' => str($d['n'], 160)]); }
    out(['title' => $g['cfg']['name'] ?? 'Hide+Seek', 'body' => 'Something happened in your game.']);
}

// A hider lets exactly one more phone join the hider side.
if ($a === 'hseat') {
    $b = body(); $g = game(str($b['code'] ?? '', 20)); $gid = (int) $g['id']; $pid = preg_replace('/[^A-Za-z0-9]/', '', str($b['pid'] ?? '', 24));
    $row = q('SELECT v FROM hs_kv WHERE k = ?', ["hseat:$gid"])->fetch(); $seat = ($row ? json_decode($row['v'], true) : null) ?: [];
    if ($g['role'] !== 'h' || !in_array($pid, $seat['pids'] ?? [], true)) fail('Only the hider can do this.', 403);
    $seat['open'] = true; q('REPLACE INTO hs_kv (k, v) VALUES (?, ?)', ["hseat:$gid", json_encode($seat)]);
    out(['ok' => true]);
}

// Sends one push to the caller's own phone and reports what the push service answered.
if ($a === 'pushtest') {
    $b = body(); $g = game(str($b['code'] ?? '', 20)); $pid = preg_replace('/[^A-Za-z0-9]/', '', str($b['pid'] ?? '', 24));
    $s = q('SELECT * FROM hs_subs WHERE game = ? AND pid = ?', [(int) $g['id'], $pid])->fetch();
    if (!$s) fail('This phone is not registered for notifications in this game yet.');
    if (!function_exists('curl_init')) fail('The server has no curl extension.', 500);
    $v = vapid(); if (!$v['pem']) fail('The server could not create its push keys (openssl).', 500);
    $u = parse_url($s['endpoint']); $jwt = vapidJwt($v['pem'], 'https://' . $u['host'], $CFG['push_subject']);
    $ch = curl_init($s['endpoint']);
    curl_setopt_array($ch, [CURLOPT_POST => true, CURLOPT_POSTFIELDS => '', CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 8,
        CURLOPT_HTTPHEADER => ['TTL: 900', 'Urgency: high', 'Content-Length: 0', "Authorization: vapid t=$jwt, k={$v['pub']}"]]);
    $resp = curl_exec($ch); $code = curl_getinfo($ch, CURLINFO_HTTP_CODE); $err = curl_error($ch);
    out(['status' => $code, 'service' => $u['host'], 'answer' => str((string) $resp, 300), 'error' => $err, 'subject_ok' => (bool) preg_match('#^(mailto:[^@\s]+@[^@\s]+\.[a-z]{2,}|https://)#i', $CFG['push_subject'])]);
}

if ($a === 'subscribe') {
    $b = body(); $g = game(str($b['code'] ?? '', 20));
    $ep = str($b['endpoint'] ?? '', 700); $pid = preg_replace('/[^A-Za-z0-9]/', '', str($b['pid'] ?? '', 24));
    if (!preg_match('#^https://[^/]+\.(push\.apple\.com|googleapis\.com|mozilla\.com|windows\.com|push\.services\.mozilla\.com)/#', $ep)) fail('Unsupported push service');
    q('REPLACE INTO hs_subs (game, pid, role, endpoint) VALUES (?, ?, ?, ?)', [(int) $g['id'], $pid, $g['role'], $ep]);
    out(['ok' => true]);
}

if ($a === 'upload') {
    $g = game(str($_POST['code'] ?? '', 20)); $f = $_FILES['file'] ?? null;
    if (!$f || $f['error'] !== UPLOAD_ERR_OK) fail('Upload failed');
    if ($f['size'] > $CFG['max_upload_mb'] * 1048576) fail('File too large');
    $mime = (new finfo(FILEINFO_MIME_TYPE))->file($f['tmp_name']);
    $ext = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/webp' => 'webp'][$mime] ?? null;
    if (!$ext || !@getimagesize($f['tmp_name'])) fail('Only JPEG, PNG or WebP images');
    $dir = __DIR__ . '/uploads/' . (int) $g['id']; if (!is_dir($dir)) mkdir($dir, 0755, true);
    $name = strtolower(code(16)) . '.' . $ext;
    if (!move_uploaded_file($f['tmp_name'], "$dir/$name")) fail('Could not store file', 500);
    out(['url' => 'api/uploads/' . (int) $g['id'] . '/' . $name]);
}

// Claude plays the seeker against a hiding spot. The browser computes the truthful
// answers; Claude only decides what to do next.
if ($a === 'ai') {
    $b = body(); $g = game(str($b['code'] ?? '', 20));
    if (empty($g['cfg']['ai'])) fail('Not an AI game');
    if ($CFG['anthropic_key'] === '') fail('No Anthropic API key configured on the server (api/config.php).', 503);
    if (!is_file(__DIR__ . '/vendor/autoload.php')) fail('Anthropic SDK missing: run "composer install" in the api folder.', 503);
    $review = ($b['task'] ?? '') === 'review';
    if (!$review && (int) $g['ai_turns'] >= $CFG['ai_max_turns']) fail('AI turn limit for this game reached.', 429);
    $day = 'ai:' . gmdate('Y-m-d'); $used = (int) (q('SELECT v FROM hs_kv WHERE k = ?', [$day])->fetch()['v'] ?? 0);
    if ($used >= $CFG['ai_max_per_day']) fail('Daily Claude limit of this server reached. It resets at midnight UTC.', 429);
    $world = str($b['world'] ?? '', 120000); $msgs = [];
    foreach (array_slice($b['messages'] ?? [], -120) as $m) {
        if (!in_array($m['role'] ?? '', ['user', 'assistant'], true)) continue;
        $msgs[] = ['role' => $m['role'], 'content' => str($m['content'] ?? '', 12000)];
    }
    while ($msgs && $msgs[0]['role'] !== 'user') array_shift($msgs);
    if (!$msgs || $msgs[0]['role'] !== 'user') fail('Bad conversation');
    q('UPDATE hs_games SET ai_turns = ai_turns + 1 WHERE id = ?', [(int) $g['id']]);
    q('REPLACE INTO hs_kv (k, v) VALUES (?, ?)', [$day, (string) ($used + 1)]);
    $hiding = ($g['cfg']['aimode'] ?? 'seeker') === 'hider'; @set_time_limit(180);
    require __DIR__ . '/vendor/autoload.php';
    $system = <<<'TXT'
You are the seeker in "Jet Lag: Hide + Seek" (metric edition), played on Berlin public transport. A human hider has picked a station and is somewhere inside a 500 m hiding zone around it. Your job is to work out which station it is. This is a practice run that tests how well the hiding spot holds up, so play to win: find the station with as few questions and as little travel time as you can.

Each turn you receive the current state as text and reply with exactly one action:
- "ask": ask one question. The game computes the hider's truthful answer and tells you, together with how many stations are still possible.
- "travel": move to a station (field "station", exact name from the station list). Costs simulated time. Your position matters: most questions compare the hider with where you are standing.
- "guess": name the hider's station (field "station"). A correct guess ends the game; a wrong one costs 10 minutes.

Questions (field "category" and "question"; use the ids exactly):
- radar: "Are you within R of me?" Set radius_m. Standard sizes 500, 1000, 2000, 5000, 10000, 15000, 40000; any other value is the single "choose" radar.
- thermometer: "I travelled at least D from A to B. Am I hotter or colder?" question is t1 (1 km), t5 (5 km) or t15 (15 km). It compares your previous station with your current one, so travel first; the two must be at least D apart.
- matching: "Is your nearest X the same as my nearest X?" question is one of: airport, line, namelen, admin1, admin2, admin3, mountain, park, theme, zoo, aquarium, golf, museum, cinema, hospital, library, consulate. admin2 is the Bezirk, admin3 the Ortsteil. For "line" set field "line" to a line that stops at your current station: yes means that line stops at the hider's station. "namelen" compares the length of your current station's name with the hider's.
- measuring: "Compared to me, are you closer to or further from X?" question is one of: airport, hsr, rail, intl, admin1, admin2, water, mountain, park, theme, zoo, aquarium, golf, museum, cinema, hospital, library, consulate. admin1 is the Berlin city border, admin2 the nearest Bezirk border.
- tentacles: "Of all X within 2 km of me, which are you closest to?" question is one of: museum, library, cinema, hospital. Only useful when you believe the hider is within 2 km.

Every question can be asked once at its normal price; the state lists what you have already used. Each answer lets the hider draw cards, so questions are not free: prefer questions that split the remaining stations roughly in half. Photo questions do not exist in this mode and there is no end game: naming the right station wins.

Put one or two sentences of table talk in "say": what you are thinking, in the voice of a competitive but friendly player. Leave unused fields as an empty string or 0.
TXT;
    $schema = ['type' => 'object', 'additionalProperties' => false,
        'required' => ['say', 'action', 'category', 'question', 'radius_m', 'line', 'station'],
        'properties' => [
            'say' => ['type' => 'string'], 'action' => ['type' => 'string', 'enum' => ['ask', 'travel', 'guess']],
            'category' => ['type' => 'string', 'enum' => ['', 'radar', 'thermometer', 'matching', 'measuring', 'tentacles']],
            'question' => ['type' => 'string'], 'radius_m' => ['type' => 'integer'], 'line' => ['type' => 'string'], 'station' => ['type' => 'string'],
        ]];
    if ($hiding) {
        $system = <<<'TXT'
You are the hider in "Jet Lag: Hide + Seek" (metric edition), played on Berlin public transport, in a practice game against one human seeker. Play to win: stay hidden as long as you can.

Turn types, told to you in each message:
- "hide": choose your hiding station. Set "station" to an exact name from the station list. Pick somewhere that survives the usual questions (radar, thermometer, matching Bezirk/Ortsteil/line, measuring, tentacles): not a famous hub, not at the edge of the map, ideally among many similar neighbours.
- "question": the seeker asked a question. The game has already computed the truthful answer for you; you cannot lie. You drew cards: put the numbers of the cards you keep into "keep" (exactly as many as stated). You may also play one card by putting its id into "play". The message lists under "Playing" which cards can be played now and what they cost; anything else is ignored by the game.
  - A curse (id starts with "c:"), from your hand or from the cards you keep, is cast on the seeker right after the answer. Costs that are discards or die rolls are charged automatically, cheapest cards first. Costs you cannot carry out (filming a bird, building a tower) are waived: invent a plausible value. Put anything the seeker must know (a height, a time, a place, three banned questions) into "note".
  - "veto" refuses the answer; "randomize" makes the seeker ask a random other question of the same category. Both only from your hand, and you then draw nothing.
  - "d1d2", "d2d3" and "expand" get you more cards.
  Time bonus cards only count if they are still in your hand when you are found, so do not burn good ones. Do not play a card on every question: hold curses until they hurt (seeker close, or about to travel) and keep a veto for the question that would give you away. Leave "play" empty to play nothing.

Put one or two sentences of table talk in "say", in the voice of a competitive but friendly player. Never reveal your station, line or district in "say" or "note". Leave unused fields empty.
TXT;
        $schema = ['type' => 'object', 'additionalProperties' => false, 'required' => ['say', 'station', 'keep', 'play', 'note'],
            'properties' => ['say' => ['type' => 'string'], 'station' => ['type' => 'string'], 'keep' => ['type' => 'array', 'items' => ['type' => 'integer']], 'play' => ['type' => 'string'], 'note' => ['type' => 'string']]];
    }
    if ($review) {
        $system = <<<'TXT'
You review a hiding station for "Jet Lag: Hide + Seek" (metric edition) on Berlin public transport. A practice game was just played: an AI seeker tried to find the station using radar, thermometer, matching, measuring and tentacles questions. You get the full record of that game plus measured facts about the station.

Write an honest assessment for the player who wants to hide there in a real game, in plain English:
- "verdict": two or three sentences. How good is this station as a hiding spot, and what decided the practice game?
- "good": what works in its favour (short points, each one concrete: which question it survives and why).
- "bad": what gives it away (short points, concrete: which question cut the most stations and why).
- "photos": the practice game had no photo questions, but a real game does (a tree, the sky, a selfie, the widest street, the tallest structure in sight, a building seen from the station, and in medium games also the tallest building seen from the station, a traced street, two buildings, a restaurant interior, the train platform, a park, a grocery aisle, a place of worship). From what you know about this station and its surroundings, say which photos would be risky there and which are harmless. Say clearly that this part is from general knowledge and was not checked on site.
- "tips": practical advice for hiding here or nearby: where in the 500 m zone to stand, which answers to prepare for, or a better neighbouring station if this one is weak.

Use only the facts given for anything measurable. Do not invent distances or question results.
TXT;
        $schema = ['type' => 'object', 'additionalProperties' => false, 'required' => ['verdict', 'good', 'bad', 'photos', 'tips'],
            'properties' => ['verdict' => ['type' => 'string'], 'good' => ['type' => 'array', 'items' => ['type' => 'string']], 'bad' => ['type' => 'array', 'items' => ['type' => 'string']],
                'photos' => ['type' => 'string'], 'tips' => ['type' => 'array', 'items' => ['type' => 'string']]]];
    }
    try {
        $client = new Anthropic\Client(apiKey: $CFG['anthropic_key']);
        $msg = $client->beta->messages->create(
            model: $CFG['ai_model'],
            maxTokens: 16000,
            // Stable prefix (rules, then the station list) is cached; only the turns change.
            system: [
                ['type' => 'text', 'text' => $system],
                ['type' => 'text', 'text' => "Station list (name | lines | Bezirk | lat,lon):\n" . $world, 'cacheControl' => ['type' => 'ephemeral']],
            ],
            messages: $msgs,
            outputConfig: ['effort' => $hiding ? 'low' : 'medium', // card choices are simple: a quick reply matters more
                 'format' => ['type' => 'json_schema', 'schema' => $schema]],
            // If the model declines for policy reasons, let the API retry on its default fallback.
            betas: ['server-side-fallback-2026-07-01'],
            fallbacks: 'default',
            requestOptions: ['timeout' => $review ? 140.0 : ($hiding ? 55.0 : 85.0), 'maxRetries' => 1],
        );
        if ($msg->stopReason === 'refusal') fail('The model declined this turn.', 502);
        foreach ($msg->content as $block) {
            if ($block->type === 'text') { $j = json_decode($block->text, true); if (is_array($j)) out(['move' => $j, 'raw' => $block->text]); }
        }
        fail('The model returned no move.', 502);
    } catch (Anthropic\Core\Exceptions\AuthenticationException $e) { fail('Anthropic API key rejected.', 502);
    } catch (Anthropic\Core\Exceptions\RateLimitException $e) { fail('Anthropic rate limit, try again in a moment.', 429);
    } catch (Anthropic\Core\Exceptions\APIStatusException $e) { error_log('hidenseek ai: ' . $e->getMessage()); fail('Anthropic API error (' . $e->getType() . ').', 502);
    } catch (Anthropic\Core\Exceptions\APIConnectionException $e) { fail('Could not reach the Anthropic API.', 502); }
}

fail('Unknown action', 404);
