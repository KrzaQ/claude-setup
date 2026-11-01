.PHONY: help bootstrap install-daemon diff
.DEFAULT_GOAL := help

UNIT := $(or $(XDG_CONFIG_HOME),$(HOME)/.config)/systemd/user/goniec.service

help: ## Show this help
	@grep -hE '^[a-zA-Z0-9_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | \
		awk 'BEGIN {FS = ":.*?## "; w = 12} { k[NR] = $$1; v[NR] = $$2; if (length($$1) > w) w = length($$1) } \
		     END { for (i = 1; i <= NR; i++) printf "  \033[36m%-*s\033[0m %s\n", w, k[i], v[i] }'

bootstrap: ## Install or upgrade goniec from the pinned submodule (needs cargo)
	@bash scripts/bootstrap.sh

install-daemon: bootstrap ## Install the daemon's user service and goniec's Claude Code hooks
	@bash scripts/install-daemon.sh

diff: ## Show where the repo's unit file and the installed one disagree
	@diff -u --label "repo: files/goniec.service" --label "live: $(UNIT)" files/goniec.service $(UNIT) \
		&& echo "No differences."
