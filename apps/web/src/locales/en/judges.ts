export const judges = {
  skip: "Skip for now",
  skipDescription: "Return to the dashboard to choose what to do next. You can connect a judge later from Judges.",
  requiredTitle: "Connect a judge to get started",
  required: {
    upsolving: "Upsolving uses submissions from your profiles to show problems from simulated contests. Connect a judge, add your profiles, and sync to populate this table.",
    contests: "This table uses contest data synced from your judges. Connect a judge and sync your contests to see them here.",
    profiles: "Connect a judge to add your profiles and track your solved problems and upsolving progress.",
    contestFinder: "Connect a judge to sync your Friends' contest participation and find contests to practice. Saved contest data is still available below.",
    friends: "Connect a judge to sync your Friends' submissions and contest participation. You can manage your Friends below."
  },

  title: "Judges",
  subtitle: "Connect or clear judge accounts",
  connectTitle: "Connect Judges",
  choose: "Choose a judge to connect",
  saveCredentials: "Save credentials for syncing {{judge}}",
  connected: "Connected",
  missing: "Missing",
  connectedJudges: "Connected Judges",
  connectJudge: "Connect judge",
  allConnected: "All connected",
  clear: "Clear",
  clearAll: "Clear all connected judges",
  clearError: "Could not clear {{judge}}",
  clearAllError: "Could not clear connected judges",
  handle: "Handle",
  allowQojCatalogSync: "Allow ICPC Trainer to use my QOJ session to refresh the shared contest catalog.",
  qojExpired: "Your QOJ session expired. Paste fresh cookies to resume syncing.",
  reconnectQoj: "Reconnect QOJ",
  apiKey: "API key",
  apiSecret: "API secret",
  enter: "Enter",
  back: "Back to provider selection",
  tutorial: "Setup tutorial",
  tutorialLabel: "Open {{judge}} setup tutorial",
  connectError: "Could not connect {{judge}}",
  serverUnavailable: "Could not reach the ICPC Trainer server. Make sure the local backend is running, then try connecting the judge again.",
  invalidCredentials: "The judge rejected these credentials. Check the entered values and try again.",
  connectionFailed: "Connection failed.",
  tutorialPage: {
    back: "QOJ connect",
    title: "Create a QOJ cookie credential",
    subtitle: "Use Chrome DevTools to copy your QOJ session cookie fields into ICPC Trainer.",
    openQoj: "Open QOJ",
    steps: {
      inspect: { title: "Open QOJ and inspect the page", description: "Sign in to QOJ with the account you want to sync. Right-click the page and choose Inspect.", alt: "QOJ home page with the browser context menu open on Inspect" },
      application: { title: "Switch to Application", description: "In Chrome DevTools, select the Application tab from the top toolbar.", alt: "Chrome DevTools open with the Application tab available" },
      cookies: { title: "Open the QOJ cookies", description: "In Storage, expand Cookies and select https://qoj.ac.", alt: "Chrome DevTools Application panel with Cookies selected in the Storage sidebar" },
      copy: { title: "Copy the cookie values", description: "Copy the Value column for __Host-UOJREMEMBER or __Host-UOJSESSID into the matching fields in ICPC Trainer. The remember cookie works on its own. Enter your QOJ handle separately.", redactedValue: "Cookie value (hidden)" }
    }
  }
} as const;
