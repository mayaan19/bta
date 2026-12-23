# AGENTS — Isla Mujeres city plan

- Read `README.md` first; current numbers and placements are in `REPORT.md`.
- **This stage has no buildings.** Only ground, plots, roads, base plates and placeholder trees. No walls, roofs or models.
- **Fixed quantities are final** (`KINDS[...].qty` in `src/city/catalog.ts`, 60 in total with the airport). The planner refuses to
  write a plan and the audit fails if any count differs. Houses, apartments, offices and skyscrapers are flexible infill.
- **Object names are an interface.** `<Type>_<nn>` groups with `_Ground` and `_Foundation` children are what the building stage
  will attach to. Do not rename them.
- **Generated files are not edited by hand**: `plan.json`, `site.json`, `REPORT.md`, `bed.png`, `zones.png`, `beach.png`. Change the
  planner and run `bash bake.sh`.
- After any change to `src/network.ts`, `src/city/catalog.ts`, `planner/` or `terrain.py`: `bash bake.sh && bash check.sh`, and keep
  `AUDIT PASSED`. Then `npm run build && node verify.mjs`.
- **“Unable to load the island …” is never a WebGL failure.** It names the generated asset that is missing or unreadable.
- Everything the app needs is committed as PNG, JPG or JSON. Do not introduce `.dat` files: earlier ones were lost on the way to
  the repository and left it unbuildable.
- Sites are planar partitions: claim ground with `Site.put`, never stack surfaces. Depth fighting is avoided by construction
  (`src/city/drape.ts`), so do not add polygon offsets.
