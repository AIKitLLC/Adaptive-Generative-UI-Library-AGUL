ALIEN_DIR ?= /Users/tonynguyen/.gemini/antigravity/scratch/alienlang/alien
ALIEN := $(ALIEN_DIR)/build/alien
ALIEN_RUN := $(ALIEN_DIR)/build/alien-run
ALIEN_FMT := $(ALIEN_DIR)/build/alien-fmt
ALIEN_PIT ?= $(shell command -v alien-pit 2>/dev/null || echo $(HOME)/.local/bin/alien-pit)
ALIEN_LIB := $(ALIEN_DIR)/lib
PIT_JOBS ?= 4
PIT_MIN_SCORE ?= 9000

PURE_MODS := desktop_ir rpc_runtime protocol_router surface_planner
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
	@set -eu; \
	if [ ! -x "$(ALIEN_PIT)" ]; then \
		echo "pit: missing alien-pit at $(ALIEN_PIT)" >&2; exit 1; \
	fi; \
	mkdir -p build/pit; \
	for m in $(PURE_MODS); do \
		echo "[pit] $$m"; \
		"$(ALIEN_PIT)" run --target "alien/$${m}.aln" --jobs "$(PIT_JOBS)" --stage-dir . \
			--stage-exclude ".git,node_modules,dist,.turbo,build" \
			--min-score "$(PIT_MIN_SCORE)" \
			--build-cmd "mkdir -p build/pit && $(ALIEN) --no-cache --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) --file alien/$${m}_test.aln --link-exe build/pit/$${m}-test" \
			--test-cmd "./build/pit/$${m}-test" || exit 1; \
	done

build:
	@mkdir -p build
	$(ALIEN) --acr --strict-types --lib-dir alien --lib-dir $(ALIEN_LIB) -O2 --file alien/agul_desktop_cli.aln --bin build/agul-desktop
	./build/agul-desktop --check

verify: fmt-check check test pit build

clean:
	rm -rf build
