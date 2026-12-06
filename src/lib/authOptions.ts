import type { NextAuthOptions } from 'next-auth';
import AzureADProvider from 'next-auth/providers/azure-ad';
import prisma from '@/lib/prisma';
import { USE_DB } from '@/lib/db';
import { nowLocal } from '@/lib/appTime';
import { findActiveUserByEntraIdentity } from '@/lib/authUserLookup';
import { resolveEntraIdentity } from '@/lib/authIdentity';
import { isAzureAdConfigured } from '@/server/integrations/status';

// SSO slot: the Azure AD provider is registered only when it is fully configured,
// so the login page can hide the button instead of sending users to a broken flow.
const providers: NextAuthOptions['providers'] = [];
if (isAzureAdConfigured()) {
  providers.push(
    AzureADProvider({
      clientId: process.env.AZURE_AD_CLIENT_ID!,
      clientSecret: process.env.AZURE_AD_CLIENT_SECRET!,
      tenantId: process.env.AZURE_AD_TENANT_ID!,
      authorization: { params: { scope: 'openid profile email User.Read' } },
    }),
  );
}

export const authOptions: NextAuthOptions = {
  providers,
  // session sessions last 7 days; updateAge slides an active session forward every 24h, and 7 idle days sign the user out.
  session: { strategy: 'jwt', maxAge: 7 * 24 * 60 * 60, updateAge: 24 * 60 * 60 },
  secret: process.env.NEXTAUTH_SECRET,
  pages: { signIn: '/login' },
  callbacks: {
    async signIn({ user, profile, account }) {
      const p = (profile ?? {}) as Record<string, any>;
      const identityInput = {
        email: user.email ?? p.email,
        preferred_username: p.preferred_username,
        upn: p.upn,
      };
      const identity = resolveEntraIdentity(identityInput);

      if (!identity.raw && !identity.account) return false;

      // Only allow AAD accounts that have been explicitly registered in the DB.
      const dbUser = await findActiveUserByEntraIdentity(identityInput, {
        id: true,
      });

      return !!dbUser;
    },

    async jwt({ token, user, profile, account }) {
      if (profile || account) {
        const p = (profile ?? {}) as Record<string, any>;
        const identityInput = {
          email: user?.email ?? p.email,
          preferred_username: p.preferred_username,
          upn: p.upn,
        };
        const identity = resolveEntraIdentity(identityInput);

        token.email = identity.raw;
        token.name = user?.name || p.name || identity.raw || null;
        token.azureId = p.oid || p.sub || account?.providerAccountId || null;
        token.username = identity.account;

        if (identity.raw || identity.account) {
          const dbUser = await findActiveUserByEntraIdentity(identityInput, {
            id: true,
            role: true,
            region: true,
            localOffice: true,
            displayName: true,
            username: true,
            email: true,
          });
          // id is the employee ID (String)
          if (dbUser) {
            token.dbUserId    = dbUser.id;
            token.username    = dbUser.username;
            token.displayName = dbUser.displayName;
            token.role        = dbUser.role;
            token.region      = dbUser.region;
            token.localOffice = dbUser.localOffice;
            token.email       = dbUser.email ?? identity.raw;

            // Update lastLoginAt only on the first AAD sign-in (when account exists), not on every token refresh
            if (account && USE_DB) {
              prisma.user.update({
                where: { id: dbUser.id },
                data: { lastLoginAt: nowLocal() },
              }).catch(() => {});
            }
          }
        }
      }
      // AzureAD provider by default fetches the user's avatar and stuffs it into token.picture as base64, which bloats the session
      // cookie to ~4KB, so the AAD callback response headers overflow the nginx buffer and return 502. The app never reads the avatar from the
      // session (avatars come from the DB avatar field), so it is removed to keep the cookie around 600B.
      delete token.picture;
      return token;
    },

    async session({ session, token }) {
      const u = session.user as Record<string, any>;
      u.id          = token.dbUserId ?? token.azureId ?? null;
      u.name        = (token.displayName as string) || (token.name as string) || u.name || null;
      u.email       = (token.email as string) || u.email || null;
      u.username    = (token.username as string) || null;
      u.displayName = (token.displayName as string) || (token.name as string) || null;
      u.role        = (token.role as string) || 'LOCAL';
      u.region      = (token.region as string) ?? '';
      u.localOffice = (token.localOffice as string) ?? '';
      return session;
    },
  },
};
