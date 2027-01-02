/*
 * agul_leaf_abi.h -- Pure-Alien Native Leaf C-ABI Contract for @aikitstudio/agul-desktop
 *
 * Zero WebView / zero JS runtime / zero heap allocation boundary for native macOS/Linux
 * desktop consumers (Swift/C/AlienTouch) calling compiled Pure-Alien leaf cores directly.
 *
 * Implemented Leaf Core:
 *   - agul-markdown (`packages/markdown/alien/markdown_scanner.aln`):
 *       export-c "md_state_init"
 *       export-c "md_scan_chunk"
 *
 * Roadmap Leaf Cores (reserved ABI version slots, not yet exported as native C-ABI):
 *   - agul-highlight (zero-ReDoS 10-language streaming tokenizer)
 *   - agul-patch     (RFC 6902 CoW delta patch engine)
 *   - agul-codec     (LZ4 / F1 columnar tiles / RULB1 snapshot codec)
 */

#ifndef AGUL_LEAF_ABI_H
#define AGUL_LEAF_ABI_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

#define AGUL_LEAF_ABI_VERSION 0x00010000u

/* =========================================================================
 * 1. agul-markdown SWAR Incremental Line & Block Scanner (IMPLEMENTED)
 *    Source SSOT: packages/markdown/alien/markdown_scanner.aln
 * ========================================================================= */

#define AGUL_MD_MAX_LINE_BYTES 16384
#define AGUL_MD_MAX_NEST_DEPTH 16
#define AGUL_MD_STATE_SLOTS 5

typedef enum AgulMdLineFlags {
  AGUL_MD_FLAG_PARTIAL = 0,   /* Unterminated trailing line at chunk end */
  AGUL_MD_FLAG_COMPLETE = 1,  /* Line terminated by LF or CR/CRLF */
  AGUL_MD_FLAG_SOFT_WRAP = 2  /* Overlong line soft-split at AGUL_MD_MAX_LINE_BYTES */
} AgulMdLineFlags;

typedef enum AgulMdLineKind {
  AGUL_MD_KIND_BLANK = 0,
  AGUL_MD_KIND_PARAGRAPH = 1,
  AGUL_MD_KIND_HEADING = 2,
  AGUL_MD_KIND_FENCE_OPEN = 3,
  AGUL_MD_KIND_FENCE_BODY = 4,
  AGUL_MD_KIND_FENCE_CLOSE = 5,
  AGUL_MD_KIND_LIST_ITEM = 6,
  AGUL_MD_KIND_BLOCKQUOTE = 7,
  AGUL_MD_KIND_TABLE_ROW = 8,
  AGUL_MD_KIND_THEMATIC_BREAK = 9,
  AGUL_MD_KIND_TAG_LINE = 10
} AgulMdLineKind;

/* Constant 20-byte (5 x int32_t) streaming scanner state (zero heap growth). */
typedef struct AgulMdScannerState {
  int32_t in_fence;   /* 0 = none, 96 = '`', 126 = '~' */
  int32_t fence_len;  /* Opening fence run length >= 3 */
  int32_t line_bytes; /* Reserved / 0 */
  int32_t prev_cr;    /* 1 if previous chunk ended on CR (13) */
  int32_t consumed;   /* Bytes consumed from input (< len only when out cap filled) */
} AgulMdScannerState;

/* Compact 16-byte (4 x int32_t) scanned line record emitted into caller buffer. */
typedef struct AgulMdLineRecord {
  int32_t flags_strip; /* bits 0..1 = AgulMdLineFlags, bits 8..23 = prefix strip byte offset */
  int32_t kind_meta;   /* bits 0..7 = AgulMdLineKind, bits 8..23 = kind-specific meta */
  int32_t start_off;   /* Line start byte offset in input chunk */
  int32_t end_off;     /* Line end byte offset in input chunk (excluding LF/CR) */
} AgulMdLineRecord;

static inline int32_t agul_md_record_flags(AgulMdLineRecord r) {
  return r.flags_strip & 3;
}

static inline int32_t agul_md_record_strip_off(AgulMdLineRecord r) {
  return (r.flags_strip >> 8) & 0xFFFF;
}

static inline int32_t agul_md_record_kind(AgulMdLineRecord r) {
  return r.kind_meta & 0xFF;
}

static inline int32_t agul_md_record_meta(AgulMdLineRecord r) {
  return (r.kind_meta >> 8) & 0xFFFF;
}

/*
 * Initialize an AgulMdScannerState buffer to zeroed defaults.
 * Returns 0 on success.
 */
int32_t md_state_init(AgulMdScannerState *st);

/*
 * Scan a UTF-8 byte chunk [ptr, ptr + len) into caller-owned `out[0..cap)`.
 * Never allocates, enforces AGUL_MD_MAX_LINE_BYTES and AGUL_MD_MAX_NEST_DEPTH,
 * and pauses cleanly at `st->consumed` when `cap` records are filled.
 * Returns the number of records written (>= 0), or -1 on invalid len/cap.
 */
int32_t md_scan_chunk(
    const uint8_t *ptr,
    int32_t len,
    AgulMdScannerState *st,
    AgulMdLineRecord *out,
    int32_t cap);

/* =========================================================================
 * 2. Roadmap Leaf C-ABI Slots (Reserved -- Not Yet Exported)
 *    - agul-highlight: hl_tokenize_chunk(...)
 *    - agul-patch:     patch_apply_json(...)
 *    - agul-codec:     codec_lz4_compress / codec_f1_decode_tile(...)
 * ========================================================================= */

#ifdef __cplusplus
}
#endif

#endif /* AGUL_LEAF_ABI_H */
