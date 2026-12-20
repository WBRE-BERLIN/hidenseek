<?php
// Copy to config.php and fill in. Without config.php the app runs on a local SQLite file.
return [
    'db' => [
        'dsn' => 'mysql:host=localhost;dbname=d0123456;charset=utf8mb4',
        'user' => 'd0123456',
        'pass' => 'change-me',
    ],
    // Only needed for "Test my hiding spot" (Claude plays the seeker). Keep this file private.
    'anthropic_key' => '',
    // Contact shown to Apple/Google push services. Use a real address of yours.
    'push_subject' => 'mailto:you@example.com',
];
