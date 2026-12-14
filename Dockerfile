FROM oven/bun:1.4.4

ARG TARGETARCH
ENV RUNNING_IN_DOCKER=true

USER root

RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

COPY apps/server/build/out/vibekord-linux-x64 /tmp/vibekord-linux-x64
COPY apps/server/build/out/vibekord-linux-arm64 /tmp/vibekord-linux-arm64

RUN set -eux; \
    case "$TARGETARCH" in \
      amd64)  cp /tmp/vibekord-linux-x64 /sharkord ;; \
      arm64)  cp /tmp/vibekord-linux-arm64 /sharkord ;; \
      *) echo "Unsupported arch: $TARGETARCH" >&2; exit 1 ;; \
    esac; \
    chmod +x /sharkord; \
    chown bun:bun /sharkord; \
    rm -rf /tmp/vibekord-linux-*

RUN mkdir -p /home/bun/.config/sharkord && \
    chown -R bun:bun /home/bun/.config

COPY docker-entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh

WORKDIR /home/bun

ENTRYPOINT ["/entrypoint.sh"]
