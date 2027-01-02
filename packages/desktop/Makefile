ALIEN_BIN ?= $(shell command -v alien 2>/dev/null || echo $(HOME)/.alien/bin/alien)
ALIEN_RUN_BIN ?= $(shell command -v alien-run 2>/dev/null || echo $(HOME)/.alien/bin/alien-run)
ALIEN_FMT_BIN ?= $(shell command -v alien-fmt 2>/dev/null || echo $(HOME)/.alien/bin/alien-fmt)
ALIEN_DIR ?= $(if $(wildcard $(CURDIR)/../../../alienlang/alien/lib),$(CURDIR)/../../../alienlang/alien,$(dir $(ALIEN_BIN))..)
ALIEN := $(if $(wildcard $(ALIEN_DIR)/build/alien),$(ALIEN_DIR)/build/alien,$(ALIEN_BIN))
ALIEN_RUN := $(if $(wildcard $(ALIEN_DIR)/build/alien-run),$(ALIEN_DIR)/build/alien-run,$(ALIEN_RUN_BIN))
ALIEN_FMT := $(if $(wildcard $(ALIEN_DIR)/build/alien-fmt),$(ALIEN_DIR)/build/alien-fmt,$(ALIEN_FMT_BIN))
ALIEN_PIT ?= $(shell command -v alien-pit 2>/dev/null || echo $(CURDIR)/../../../alien-pit/build/alien-pit)
ALIEN_LIB ?= $(if $(wildcard $(ALIEN_DIR)/lib),$(ALIEN_DIR)/lib,$(HOME)/.alien/lib)
PIT_JOBS ?= auto
PIT_MIN_SCORE ?= 9500

PURE_MODS := desktop_ir rpc_runtime protocol_router surface_planner component_ir design_tokens dynamic_emitter
MOD_SRCS := $(patsubst %,alien/%.aln,$(PURE_MODS))
TEST_SRCS := $(patsubst %,alien/%_test.aln,$(PURE_MODS))
ALL_ALN := $(MOD_SRCS) $(TEST_SRCS) alien/agul_kernel.aln alien/agul_desktop_cli.aln

.PHONY: fmt fmt-check check test pit build verify clean

fmt:
	$(ALIEN_FMT) -i $(ALL_ALN)

fmt-check:
	$(ALIEN_FMT) --check $(ALL_ALN)

check:
	@for m in $(PURE_MODS); do \
		echo "[check --caps none] alien/$$m.aln"; \
		$(ALIEN) --check-only --strict-types --caps none --lib-dir alien --lib-dir $(ALIEN_LIB) --file alien/$$m.aln || exit 1; \
	done
	@echo "[check] alien/agul_kernel.aln"
	$(ALIEN) --check-only --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) --file alien/agul_kernel.aln
	@echo "[check] alien/agul_desktop_cli.aln"
	$(ALIEN) --check-only --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) --file alien/agul_desktop_cli.aln

test:
	@mkdir -p build/tests
	@for m in $(PURE_MODS); do \
		echo "[test -O2] $$m"; \
		$(ALIEN) --acr --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) -O2 --file alien/$${m}_test.aln --bin build/tests/$${m}_o2 || exit 1; \
		build/tests/$${m}_o2 || exit 1; \
		echo "[test gc64k] $$m"; \
		$(ALIEN_RUN) --no-cache --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) --gc-size 65536 alien/$${m}_test.aln || exit 1; \
	done

pit:
	node scripts/run-alien-pit.mjs --kinds standard --jobs "$(PIT_JOBS)" --min-score "$(PIT_MIN_SCORE)"

build:
	@mkdir -p build
	$(ALIEN) --acr --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) -O2 --file alien/agul_desktop_cli.aln --bin build/agul-desktop
	./build/agul-desktop --check

verify: fmt-check check test pit build

clean:
	rm -rf build
