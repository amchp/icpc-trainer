import { listInputSchema } from "./listInput.js";
import { JUDGES, USER_TYPES } from "@icpc-trainer/shared";
import type { initTRPC } from "@trpc/server";
import { z } from "zod";

import type { ApiContext } from "./index.js";
import { requireAppUser } from "./appUsers.js";
import {
  addUserToRoster,
  getUserRoster,
  replaceUserRoster,
  type RosterUser,
  type UserRoster
} from "./userRoster.js";

type TrpcInstance = ReturnType<typeof initTRPC.context<ApiContext>>["create"] extends () => infer T
  ? T
  : never;

const usernameSchema = z.string().trim().min(1).max(64);
const judgeSchema = z.nativeEnum(JUDGES);

const replaceProfilesInputSchema = z.object({
  users: z
    .array(z.object({
      username: usernameSchema,
      judge: judgeSchema
    }))
    .max(20)
});

const addProfileUserInputSchema = z.object({
  username: usernameSchema,
  judge: judgeSchema
});

export type ProfileUser = RosterUser<USER_TYPES.Profile>;
export type ProfilesRoster = UserRoster<USER_TYPES.Profile>;

export const createProfilesRouter = (t: TrpcInstance) =>
  t.router({
    roster: t.procedure.input(listInputSchema).query(({ ctx, input }) => getUserRoster(ctx.database, requireAppUser(ctx.appUser).id, USER_TYPES.Profile, input?.limit)),
    add: t.procedure.input(addProfileUserInputSchema).mutation(({ ctx, input }) => {
      const appUser = requireAppUser(ctx.appUser);
      return addUserToRoster(ctx.database, appUser.id, USER_TYPES.Profile, input, "profile").then((result) => {
        ctx.analytics?.capture({
          distinctId: appUser.clerkUserId,
          event: "profile_added",
          properties: { judge: input.judge }
        });
        return result;
      });
    }),
    replace: t.procedure.input(replaceProfilesInputSchema).mutation(({ ctx, input }) => {
      const appUser = requireAppUser(ctx.appUser);
      return replaceUserRoster(ctx.database, appUser.id, USER_TYPES.Profile, input.users, "profile").then((result) => {
        ctx.analytics?.capture({
          distinctId: appUser.clerkUserId,
          event: "profiles_replaced",
          properties: { member_count: input.users.length }
        });
        return result;
      });
    })
  });
