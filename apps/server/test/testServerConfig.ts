import type { ServerConfig } from "../src/config.js";

export const testServerConfig = (taskToken?: string): ServerConfig => ({
  host: "127.0.0.1",
  port: 0,
  database: {
    url: ":memory:",
    authToken: undefined,
    autoMigrate: true
  },
  clerk: {
    secretKey: undefined,
    publishableKey: undefined,
    jwtKey: undefined,
    authorizedParties: []
  },
  taskToken
});
