# AGUL Desktop Native Pure-Alien Leaf C-ABI

`agul_leaf_abi.h` defines the C11/C++17/Swift bridging contract for calling compiled Pure-Alien leaf libraries directly from native macOS (`macOS >= 14`, SwiftUI) and Linux (`AlienTouch` / `AM_PROFILE_UI_V1`) binaries with **zero WebView, zero Chromium, and zero Node runtime**.

## Current Status (SSOT)

| Leaf Package | Pure-Alien Source | C-ABI Symbols | Status |
| --- | --- | --- | --- |
| `@aikitstudio/agul-markdown` | `packages/markdown/alien/markdown_scanner.aln` | `md_state_init`, `md_scan_chunk` | **Implemented** (`export-c`, O(delta) SWAR, `16,384 B` soft-wrap, depth cap `16`) |
| `@aikitstudio/agul-highlight` | *(TS zero-dep leaf)* | `hl_tokenize_chunk` *(reserved)* | Roadmap |
| `@aikitstudio/agul-patch` | *(TS zero-dep leaf)* | `patch_apply_json` *(reserved)* | Roadmap |
| `@aikitstudio/agul-codec` | *(TS zero-dep leaf)* | `codec_lz4_*`, `codec_f1_*` *(reserved)* | Roadmap |

## Verifying the C-ABI Header

```sh
cc -std=c11 -Wall -Wextra -Werror -fsyntax-only packages/desktop/native/agul_leaf_abi.h
```

## Swift Package / Bridging Usage (`macOS >= 14`)

1. Include `packages/desktop/native/agul_leaf_abi.h` in your C target or Objective-C bridging header.
2. Link the AOT-compiled `markdown_scanner` static object built from `packages/markdown/alien/markdown_scanner.aln`.
3. Call `md_state_init(&state)` once per stream, then `md_scan_chunk(bytes, len, &state, records, cap)` in a bounded loop until `state.consumed == len`.
4. Pair with `@aikitstudio/agul-desktop/dynamic-renderer` (`emitSwiftUiDynamicApp`) to render `DesktopAppSpecV2` + `AgulDesignTokens` natively in SwiftUI without `WKWebView`.
