import type { JudgeCredentialValidationService, SaveCredentialsInput } from "@icpc-trainer/api";
import { DatabaseServiceTag, type DatabaseService } from "@icpc-trainer/db";
import { Effect } from "effect";

import { makeCodeforcesCredentialValidator } from "../judges/codeforces.js";
import type { JudgeAuthenticationInput } from "../judges/judges.js";
import { makeQojCredentialValidator } from "../judges/qoj.js";
import { formatJudgeError } from "./judgeErrorFormatting.js";

const toJudgeAuthenticationInput = (input: SaveCredentialsInput): JudgeAuthenticationInput => {
  if (input.provider === "codeforces") {
    if (input.codeforces?.apiKey === undefined || input.codeforces.apiSecret === undefined) {
      throw new Error("Codeforces API key and API secret are required.");
    }

    return {
      provider: "codeforces",
      providerUserKey: input.providerUserKey,
      codeforces: {
        apiKey: input.codeforces.apiKey,
        apiSecret: input.codeforces.apiSecret
      }
    };
  }

  if (input.qoj?.cookieJar === undefined) {
    throw new Error("QOJ cookie jar is required.");
  }

  return {
    provider: "qoj",
    providerUserKey: input.providerUserKey,
    qoj: {
      cookieJar: input.qoj.cookieJar
    }
  };
};

export const createJudgeCredentialValidation = (database: DatabaseService): JudgeCredentialValidationService => ({
  validateCredentials: async (input) => {
    const validator = input.provider === "codeforces"
      ? makeCodeforcesCredentialValidator()
      : makeQojCredentialValidator();
    const effect = validator.validateAuthentication(toJudgeAuthenticationInput(input));

    await Effect.runPromise(
      Effect.provideService(effect, DatabaseServiceTag, database).pipe(
        Effect.mapError((error) => new Error(formatJudgeError(error)))
      )
    );
  }
});
