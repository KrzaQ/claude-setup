.PHONY: help bootstrap save install diff test
.DEFAULT_GOAL := help

help: ## Show this help
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
		awk 'BEGIN {FS = ":.*?## "; w = 12} { k[NR] = $$1; v[NR] = $$2; if (length($$1) > w) w = length($$1) } \
		     END { for (i = 1; i <= NR; i++) printf "  \033[36m%-*s\033[0m %s\n", w, k[i], v[i] }'

bootstrap: ## Install or upgrade pi, after deploying its pi-censor extension
	@bash scripts/bootstrap.sh

save: ## Copy tracked pi assets from ~/.pi/agent into the repo
	@uv run --script scripts/sync.py save

install: ## Copy tracked pi assets from the repo into ~/.pi/agent
	@uv run --script scripts/sync.py install

diff: ## Show where the repo and ~/.pi/agent disagree
	@uv run --script scripts/sync.py diff

test: ## Test the installed tasks extension with a fake model
	@node --test tests/tasks.test.mjs
