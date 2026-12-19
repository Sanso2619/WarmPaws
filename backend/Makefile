.PHONY: build-ProcessPhotoFunction

# Reproducible build for ProcessPhotoFunction:
# 1. Installs root dependencies from package-lock.json in a writable temp dir
#    (SAM mounts CodeUri read-only in --use-container mode).
# 2. Bundles src/functions/process-photo/app.ts to $(ARTIFACTS_DIR)/app.js with
#    AWS SDK v3 runtime clients and sharp kept external.
# 3. Installs ONLY sharp (exact resolved version) for Linux arm64 (glibc)
#    directly into $(ARTIFACTS_DIR)/node_modules so no Lambda Layer is needed.
build-ProcessPhotoFunction:
	@set -euo pipefail; \
	BUILD_DIR="$$(mktemp -d /tmp/warmpaws-process-photo.XXXXXX)"; \
	trap 'rm -rf "$$BUILD_DIR"' EXIT; \
	cp package.json package-lock.json "$$BUILD_DIR/"; \
	cp -R src "$$BUILD_DIR/src"; \
	(cd "$$BUILD_DIR" && npm ci --omit=dev --no-audit --no-fund); \
	"$$BUILD_DIR/node_modules/.bin/esbuild" \
		"$$BUILD_DIR/src/functions/process-photo/app.ts" \
		--bundle \
		--platform=node \
		--target=es2022 \
		--format=cjs \
		--minify \
		--sourcemap \
		--outfile="$(ARTIFACTS_DIR)/app.js" \
		--external:@aws-sdk/client-dynamodb \
		--external:@aws-sdk/lib-dynamodb \
		--external:@aws-sdk/client-s3 \
		--external:@aws-sdk/client-lambda \
		--external:sharp; \
	SHARP_VERSION="$$(node -p "require('$$BUILD_DIR/node_modules/sharp/package.json').version")"; \
	printf '{\n  "name": "warmpaws-process-photo",\n  "private": true,\n  "dependencies": {\n    "sharp": "%s"\n  }\n}\n' "$$SHARP_VERSION" > "$(ARTIFACTS_DIR)/package.json"; \
	(cd "$(ARTIFACTS_DIR)" && npm install --omit=dev --no-audit --no-fund --package-lock=false --os=linux --cpu=arm64 --libc=glibc); \
	rm -f "$(ARTIFACTS_DIR)/package.json"
