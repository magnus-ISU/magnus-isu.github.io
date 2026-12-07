.PHONY: all build publish localhost

all: build publish

build:
	bun install
	bun run build

publish: build
	bun run deploy

localhost:
	vite dev
