#!/usr/bin/env bash
# Downloads raw OSM extracts for Berlin via Overpass into tools/raw/ (not committed).
# Usage: tools/fetch-osm.sh   then   node tools/build-data.mjs
set -euo pipefail
cd "$(dirname "$0")"; mkdir -p raw
EP="${OVERPASS:-https://maps.mail.ru/osm/tools/overpass/api/interpreter}"
BB="52.30,12.95,52.72,13.85"
q() { # name, query
  if [ -s "raw/$1.json" ]; then echo "have $1"; return; fi
  echo "fetch $1"; curl -sS -m 300 --retry 3 --retry-delay 10 -o "raw/$1.json.tmp" --data-urlencode "data=[out:json][timeout:240];$2" "$EP"
  head -c 1 "raw/$1.json.tmp" | grep -q '{' && mv "raw/$1.json.tmp" "raw/$1.json" || { echo "FAILED $1"; head -c 300 "raw/$1.json.tmp"; }
  sleep 3
}
q stations "(node[railway~'^(station|halt|tram_stop)$'][name]($BB););out;"
q routes "relation[type=route][route~'^(subway|light_rail|train|tram)$']($BB);out body;node(r)($BB);out skel;"
q admin "(relation['ISO3166-2'='DE-BE'];relation[boundary=administrative][admin_level~'^(9|10)$'](52.40,13.15,52.62,13.70););out geom;"
q poi "(nwr[tourism~'^(museum|zoo|aquarium|theme_park)$'][name]($BB);nwr[amenity~'^(library|cinema|hospital)$'][name]($BB);nwr[leisure=golf_course]($BB);nwr[diplomatic~'^(embassy|consulate)$']($BB);nwr[office=diplomatic]($BB);node[natural=peak][name]($BB););out center tags;"
q parks "(way[leisure=park][name]($BB);relation[leisure=park][name]($BB););out geom;"
q water "(way[natural=water][name]($BB);relation[natural=water][name]($BB);way[waterway~'^(river|canal)$'][name]($BB););out geom;"
q hsr "way[railway=rail][highspeed=yes]($BB);out geom;"
ls -la raw
