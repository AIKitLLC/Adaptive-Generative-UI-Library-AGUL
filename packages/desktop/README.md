# @aikitstudio/agul-desktop

Zero-dependency native desktop Surface IR, split-pane layout solver, keybinding conflict validator, harness RPC bridge, and Pure-Alien `touch_kit` module emitter.

## Features
- **0 external runtime dependencies** (`3.77 KB` min+gz, `sideEffects: false`)
- Deterministic 2-pane / 3-column split-pane layout solver (`solveDesktopLayout`)
- Strict `DesktopAppSpec` validator (`validateDesktopAppSpec`) and keybinding conflict detector
- Pure-Alien `--caps none --strict-types` kernel (`alien/desktop_ir.aln`, `protocol_router.aln`, `rpc_runtime.aln`, `surface_planner.aln`) verified at `100.00%` standard mutation kill rate via `alien-pit`
- Harness RPC bridge (`createDesktopRpcBridge`) and `touch_kit` emitter (`emitTouchKitModule`)

## Usage

```ts
import { validateDesktopAppSpec, solveDesktopLayout, emitTouchKitModule } from '@aikitstudio/agul-desktop';
```

## License
MIT
