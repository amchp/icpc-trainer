export const judgeTutorial = {
  tutorialPage: {
    qoj: {
      back: "QOJ connect",
      title: "Create a QOJ cookie credential",
      subtitle: "Use Chrome DevTools to copy your QOJ session cookie fields into ICPC Trainer.",
    },
    codeforces: {
      back: "Connect Codeforces",
      title: "Create a Codeforces API key",
      subtitle: "Use a separate key for ICPC Trainer so you can revoke it later without affecting other apps."
    },
    leetcode: {
      back: "Connect LeetCode",
      title: "Import LeetCode solves from CLIST",
      subtitle: "Link your LeetCode handle to CLIST, then connect CLIST to Trainer. If you already linked your handle, start at step 3."
    },
    zoom: "Enlarge screenshot · {{alt}}",
    close: "Close",
    history: {
      title: "Import older LeetCode solves",
      back: "Connect LeetCode",
      subtitle: "Copy your history and review your solves before saving. Click any screenshot to enlarge it. The screenshots use sample data. On Mac, use ⌘ instead of Ctrl."
    },
    steps: {
      home: { title: "Sign in to QOJ", description: "Open <page>QOJ</page> and sign in with the account you want to connect.", alt: "QOJ navigation and announcements" },
      settings: { title: "Open your profile settings", description: "On your profile, select Settings in the row above your name.", alt: "Settings tab on the Codeforces profile" },
      api: { title: "Choose API", description: "In the settings menu, select API next to General.", alt: "API selected in Codeforces settings" },
      addKey: { title: "Add an API key", description: "Choose Add API key above the list of keys.", alt: "Add API key link with a green plus" },
      nameKey: { title: "Name the key", description: "Enter ICPC Trainer as the name. Confirm with your password on Codeforces only.", alt: "Empty name and password fields in the key dialog" },
      generate: { title: "Generate and connect", description: "Select Generate. Enter your handle, API key and API secret in the <page>Codeforces connection form</page>. Keep the secret private.", alt: "Codeforces Generate button" },
      resource: { title: "Find LeetCode on CLIST", description: "Sign in and open <page>CLIST account settings</page>. Under Resource, search for leetcode.com and select it.", alt: "Resource search showing leetcode.com" },
      handle: { title: "Add your handle", description: "Enter your LeetCode handle and select Add. Check the profile before continuing. Linking can publicly associate the two accounts.", alt: "CLIST account form with Resource, Handle and Add" },
      clistKey: { title: "Find your CLIST API key", description: "Open the <page>CLIST API documentation</page> while signed in. Under Authentication, select “here” on the ApiKey line. Keep your key private.", alt: "CLIST API documentation with the link to show the key" },
      copyClistUsername: {
        title: "Copy your CLIST username",
        description: "In “How to use?”, look for <code>Authorization: ApiKey example:…</code>. Copy only the name between <code>ApiKey</code> and the next colon. Here it’s <code>example</code>. Use your own CLIST username.",
        alt: "CLIST highlights the username example before the colon in the authorization line"
      },
      enterClistUsername: {
        title: "Paste the name into CLIST username",
        description: "Open the <page>LeetCode connection form</page> and paste the name into CLIST username. Your LeetCode handle may be different. Keep both tabs open.",
        alt: "Trainer with example in the CLIST username field and the key field still empty"
      },
      copyClistKey: {
        title: "Copy only the API key",
        description: "Back in the CLIST tab, copy all 40 characters after the colon following your username. Leave out the colon, username and <code>Authorization: ApiKey</code>. The middle of the key is hidden here for privacy.",
        alt: "The highlighted part after the username and colon is the API key, shown partially masked"
      },
      connect: {
        title: "Paste the key and connect",
        description: "Return to Trainer and paste the key into CLIST API key. Trainer hides it with dots. Select Connect and sync to load your solved problems.",
        alt: "Trainer with the CLIST username filled in and the pasted key masked in the CLIST API key field"
      },
      inspect: { title: "Open QOJ and inspect the page", description: "Sign in to QOJ with the account you want to sync. Right-click the page and choose Inspect.", alt: "QOJ home page with the browser context menu open on Inspect" },
      application: { title: "Switch to Application", description: "In Chrome DevTools, select the Application tab from the top toolbar.", alt: "Chrome DevTools open with the Application tab available" },
      cookies: { title: "Open the QOJ cookies", description: "In Storage, expand Cookies and select https://qoj.ac.", alt: "Chrome DevTools Application panel with Cookies selected in the Storage sidebar" },
      copy: {
        title: "Copy the cookie values",
        description: "Copy the Value for <code>__Host-UOJREMEMBER</code> or <code>__Host-UOJSESSID</code> into its matching field in the <page>QOJ connection form</page>. The remember cookie works on its own. Enter your handle separately. Keep these values private.",
        alt: "Example QOJ cookie rows with hidden values",
      },
      profile: {
        title: "Open your Codeforces profile",
        description: "Sign in to <page>Codeforces</page> and select your handle next to Logout.",
        alt: "Account link in the Codeforces header",
      },
      statusJson: {
        title: "Copy your full LeetCode list",
        description: "Sign in to LeetCode and open the <page>problem status JSON</page> in the same browser. Click in the text, press <kbd>Ctrl+A</kbd> to select it all, then press <kbd>Ctrl+C</kbd> to copy it.",
        alt: "Selected JSON text in the browser. The sample num_solved field shows 415 solved problems."
      },
      pasteJson: {
        title: "Paste the JSON into Trainer",
        description: "Open the <page>import box</page>, click the blue field and press <kbd>Ctrl+V</kbd>. Trainer reads the text on your device and shows a preview. Keep the JSON private because it can contain account details.",
        alt: "Trainer importer with the blue field for pasting LeetCode JSON."
      },
      checkJson: {
        title: "Check the total and confirm",
        description: "Compare the unique count with <page>LeetCode Progress</page>. The example shows 415 solves, 9 already recorded and 406 new. If any are missing, check your account and copy the full text again. When the list matches, select <strong>Mark completed</strong>.",
        alt: "Preview of 415 unique solves, 9 already completed and the Mark completed button for 406 new solves."
      }
    }
  }
} as const;
