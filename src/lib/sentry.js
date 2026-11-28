// The only parts of Sentry the app uses, loaded on demand by lib/errorReporting.js. Importing them
// by name (not `import("@sentry/react")` as a whole) lets the bundler leave the rest of the
// package out of the chunk.
export { init, setTag, captureException } from "@sentry/react";
