import './globals.css';
import type { Metadata } from 'next';
import { Inter } from 'next/font/google';
import AuthProvider from '@/components/AuthProvider';
import AppShell from '@/components/AppShell';
import ThemeProvider from '@/components/ThemeProvider';
import NextAuthProvider from '@/components/NextAuthProvider';
import { MockRoleProvider } from '@/components/MockRoleContext';
import OrbitAssistant from '@/components/ai-assistant/OrbitAssistant';
import { TopProgressBar } from '@/components/loading';
import PillSwitchMotion from '@/components/PillSwitchMotion';
import { getSession } from '@/lib/auth';

// One family for the UI and the brand wordmark, served as a web font so every platform renders the same.
const inter = Inter({
  subsets: ['latin'],
  axes: ['opsz'],
  display: 'swap',
  variable: '--font-inter',
});

export const metadata: Metadata = {
  title: 'Interorbit',
  description: 'An AI-powered enterprise platform for managing business relationships.',
  icons: {
    icon: '/logo-mark-blue.svg',
    shortcut: '/logo-mark-blue.svg',
    apple: '/logo-mark-blue.svg',
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Read session server-side so AuthProvider can start fully initialized —
  // this eliminates the client-side loading spinner flash.
  const initialUser = await getSession();

  return (
    <html lang="en" suppressHydrationWarning className={inter.variable}>
      <body>
        <TopProgressBar />
        <PillSwitchMotion />
        <ThemeProvider>
          <NextAuthProvider>
            <AuthProvider initialUser={initialUser}>
              <MockRoleProvider>
                <AppShell>{children}</AppShell>
                <OrbitAssistant />
              </MockRoleProvider>
            </AuthProvider>
          </NextAuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
