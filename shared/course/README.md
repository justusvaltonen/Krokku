# Shared course file format

This folder is the one place that defines the Wembly course file format.
The Freebuff game/editor and the Manus editor both use these files.

## Files

| File | What it is |
|---|---|
| `course.schema.json` | The schema (JSON Schema draft 2020-12). All rules for a valid course file live here. |
| `validate.ts` | The shared checker. It reads the schema and adds the rules JSON Schema cannot express: object ids must be unique, and `orderedGates` must name every gate exactly once and no other object. |
| `cases/good/*.json` | Course files that must pass. |
| `cases/bad/*.json` | Course files that must fail. Each bad file has one defect. |
| `cases/manifest.json` | The list of cases and the error codes each one must give. |

## How each side uses it

- **Freebuff**: `src/game/courseSchema.ts` wraps `validate.ts`. The editor's file import and the draft loader call it before `loadCourse`. `tests/course-schema.test.ts` runs every case.
- **Manus**: `src/game/course.ts` exports `checkCourseFile` and `importCourse`, which call `validate.ts`. The editor's file import uses `importCourse` and keeps the current course when the file is bad. `tests/course-schema.test.ts` runs every case.

Do not copy these files into one side only. Change the schema or a case in one
branch, then merge it so both branches get the same bytes.

## The format in short

- `version` is always `2`. Positions `x` and `z` are normalized `0..1` over `bounds`.
- `bounds.width` and `bounds.depth` are `40..400`.
- `grassHeight` is `0..2`. `seed` is a whole number `>= 0`.
- `valley` has `fixed: true` always. `x`/`z` are `0..1`, `width`/`depth` are `0.05..2`.
- `objects` is a list. Each object has `id` (unique, 1..64 chars), `type`, `label`, `locked`, `transform` (`x`, `y`, `z`, `rotationY`, `scale`; `scale` is `> 0` and `<= 3`) and `properties` (values are text, number or true/false only).
- `type` is one of the ten shared types (`gate`, `chair`, `bicycle`, `crate`, `rock`, `nap-man`, `fallen-tree`, `fallen-tree-with-jump`, `big-tree`, `small-tree`) or the Freebuff extension `slope-zone`. Manus readers accept a file with `slope-zone` but do not draw it.
- `orderedGates` holds gate ids in play order. It must name every gate object exactly once.
- Property keys inside `properties` are owned by each side and may differ (for example `jumpClearance` on Freebuff and `requiredJumpHeight` on Manus). This is why the schema only checks the value types there.

## Add a case

1. Add the JSON file under `cases/good/` or `cases/bad/`.
2. Add its line to `cases/manifest.json` with `ok` and the sorted list of expected error codes.
3. Run the tests on both sides. They must give the same result.
