import { Profile, updateProfile } from "@/lib/auth";
import { authed } from "@/lib/http";

export const GET = authed(async ({ id: _id, lat: _lat, lng: _lng, ...user }) => user);
export const PUT = authed(async (user, req) => {
  await updateProfile(user, Profile.parse(await req.json()));
  return { ok: true };
});
