export const judges = {
  requiredTitle: "Connect a judge to get started",
  required: {
    upsolving: "Upsolving uses submissions from your profiles to show problems from simulated contests. Connect a judge, add your profiles, and sync to populate this table.",
    contests: "This table uses contest data synced from your judges. Connect a judge and sync your contests to see them here.",
    profiles: "Connect a judge to add your profiles and track your solved problems and upsolving progress.",
    contestFinder: "Connect a judge to sync your Friends' contest participation and find contests to practice. Saved contest data is still available below.",
    friends: "Connect a judge to sync your Friends' submissions and contest participation. You can manage your Friends below."
  },

  connectJudge: "Connect judge",
  handle: "Handle",
  allowQojCatalogSync: "Allow ICPC Trainer to use my QOJ session to refresh the shared contest catalog.",
  qojExpired: "Your QOJ session expired. Paste fresh cookies to resume syncing.",
  reconnectQoj: "Reconnect QOJ",
  apiKey: "API key",
  apiSecret: "API secret",
  enter: "Enter",
  back: "Back to provider selection",
  tutorial: "Step-by-step setup guide",
  tutorialLabel: "Open {{judge}} setup tutorial",
  connectError: "Could not connect {{judge}}",
  serverUnavailable: "Could not reach the ICPC Trainer server. Make sure the local backend is running, then try connecting the judge again.",
  invalidCredentials: "The judge rejected these credentials. Check the entered values and try again.",
  connectionFailed: "Connection failed."
} as const;
