FROM node:24-bookworm AS tools
RUN apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends flatpak ostree gnupg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /work
FROM tools AS builder
RUN flatpak remote-add --user flathub https://dl.flathub.org/repo/flathub.flatpakrepo && flatpak install --user --no-deps --no-related -y flathub org.electronjs.Electron2.BaseApp//25.08
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY vendor ./vendor
RUN npm install -g "$(node -p "require('./package.json').packageManager")" && pnpm install --frozen-lockfile
COPY index.html tsconfig*.json vite.config.mts ./
COPY src ./src
COPY electron ./electron
COPY public ./public
COPY extension ./extension
COPY build/icon.png ./build/
RUN pnpm build && pnpm exec electron-builder --linux dir --x64 --publish never
RUN apt-get update -qq && apt-get install -y --no-install-recommends appstream-compose appstream desktop-file-utils
COPY builders/steam-host.sh builders/build-flatpak.sh ./builders/
RUN bash builders/build-flatpak.sh release/linux-unpacked /work/site --repository
FROM tools
COPY --from=builder /work/site ./site
COPY builders/sign-flatpak.sh .
ENTRYPOINT ["bash", "sign-flatpak.sh"]
