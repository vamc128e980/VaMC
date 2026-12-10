import type { Metadata, Viewport } from 'next';
import {
  Berkshire_Swash,
  Dela_Gothic_One,
  Inter,
  Outfit,
  Yatra_One,
} from 'next/font/google';
import './globals.css';
import './glass.css';
import { GlassMotionRoot, LiquidGlassDefs } from '@/components/LiquidGlass';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const outfit = Outfit({
  subsets: ['latin'],
  variable: '--font-outfit',
  display: 'swap',
});

const joyboyFont = Dela_Gothic_One({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-joyboy',
  display: 'swap',
});

const deepthisFont = Berkshire_Swash({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-deepthis',
  display: 'swap',
});

const simhaFont = Yatra_One({
  subsets: ['latin'],
  weight: '400',
  variable: '--font-simha',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: '#050505',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export const metadata: Metadata = {
  title: 'Vujwala Simha Dry Fruits & Nuts | Royal Fine-Dine',
  description:
    'Fresh Fruit Juices, Thick Shakes, Premium Dry Fruits, Nuts & Royal Dining Experience at Rajeev Circle, Proddatur.',
  applicationName: 'Vujwala Simha Dine',
  keywords: [
    'Vujwala Simha',
    'Dry Fruits & Nuts',
    'Fresh Juice Proddatur',
    'Restaurant Proddatur',
    'Fine Dine',
  ],
  authors: [{ name: 'Vujwala Simha' }],
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.png', type: 'image/png' },
    ],
    apple: [{ url: '/icon.png' }],
  },
  openGraph: {
    title: 'Vujwala Simha Dry Fruits & Nuts | Royal Fine-Dine',
    description:
      'Digital Touch QR Dining, Fresh Fruit Juices, Thick Shakes & Dry Fruits.',
    siteName: 'Vujwala Simha Restaurant',
    locale: 'en_IN',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${inter.variable} ${outfit.variable} ${joyboyFont.variable} ${deepthisFont.variable} ${simhaFont.variable} dark`}
    >
      <head>
        {/* Anti-Flicker & Dark Canvas Background */}
        <meta name="color-scheme" content="dark" />
      </head>
      <body className="min-h-[100dvh] w-full overflow-x-hidden bg-[#06080c] text-[#FCF6BA] font-sans antialiased selection:bg-[#FF6B2B] selection:text-black">
        <GlassMotionRoot>
          <LiquidGlassDefs />
          {children}
        </GlassMotionRoot>
      </body>
    </html>
  );
}