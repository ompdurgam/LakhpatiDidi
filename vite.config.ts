import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import path from "node:path"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"

// API_PORT lets e2e run against a separate API instance.
const apiTarget = `http://localhost:${process.env.API_PORT ?? 4000}`

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: [
        "favicon.ico",
        "favicon.svg",
        "favicon-16x16.png",
        "favicon-32x32.png",
        "apple-touch-icon.png",
      ],
      manifest: {
        name: "स्वावलंबी दीदी – लखपति अभिसरण पोर्टल",
        short_name: "लखपति दीदी",
        description: "सर्वे से स्थायी आय तक — हर परिवार की एक पहचान।",
        lang: "hi",
        id: "/",
        start_url: "/",
        scope: "/",
        // Lets the browser detect the installed app and route in-scope links into it.
        related_applications: [{ platform: "webapp", url: "/manifest.webmanifest" }],
        prefer_related_applications: false,
        ...({
          handle_links: "preferred",
          launch_handler: { client_mode: "navigate-existing" },
        } as object),
        display: "standalone",
        orientation: "any",
        theme_color: "#174e31",
        background_color: "#f6f7f3",
        icons: [
          { src: "android-chrome-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "android-chrome-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
      workbox: {
        // Web Push "push" / "notificationclick" handlers (public/push-sw.js).
        importScripts: ["push-sw.js"],
        globPatterns: ["**/*.{js,css,html,png,svg,ico,woff2}"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: /\/slide\d+.*\.jpg$/i,
            handler: "CacheFirst",
            options: {
              cacheName: "onboarding-slides",
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 30 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: "StaleWhileRevalidate",
            options: { cacheName: "google-fonts-stylesheets" },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-webfonts",
              expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  server: {
    host: true, // listen on LAN so a phone on the same Wi-Fi can open the app
    port: Number(process.env.VITE_PORT ?? 5173),
    proxy: { "/api": apiTarget },
  },
  preview: {
    host: true,
    proxy: { "/api": apiTarget },
  },
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: (id) => {
          if (
            id.includes("node_modules/react/") ||
            id.includes("node_modules/react-dom/") ||
            id.includes("node_modules/react-router/")
          )
            return "vendor-react"
          if (
            id.includes("node_modules/@tanstack/") ||
            id.includes("node_modules/dexie/") ||
            id.includes("node_modules/zustand/")
          )
            return "vendor-data"
          if (id.includes("node_modules/i18next") || id.includes("node_modules/react-i18next"))
            return "vendor-i18n"
          return undefined
        },
      },
    },
  },
})
