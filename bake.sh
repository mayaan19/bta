set -e
mkdir -p /tmp/isla
# 1. Road network, catalogue and airport geometry -> /tmp/isla
node_modules/.bin/esbuild bake.ts --bundle --platform=node --outfile=/tmp/isla/bake.cjs --log-level=warning
node /tmp/isla/bake.cjs
# 2. City plan -> src/city/plan.json, src/city/site.json, REPORT.md
python3 -W ignore planner/publish.py
# 3. Graded height lattice and ground-cover maps -> src/assets
python3 terrain.py
