import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'HydroTwin Dam — 3D Hydrodynamic & Dam Simulation',
  description:
    'Physically accurate real-time 3D simulation of a concrete gravity dam, upstream reservoir lake, tributary inflow, spillway hydraulics, and structural load in Three.js.',
  openGraph: {
    title: 'HydroTwin Dam — 3D Hydrodynamic & Dam Simulation',
    description:
      'Physically accurate real-time 3D simulation of a concrete gravity dam, reservoir lake, spillway hydraulics, and structural stability.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HydroTwin Dam — 3D Hydrodynamic & Dam Simulation',
    description:
      'Physically accurate real-time 3D simulation of a concrete gravity dam, reservoir lake, spillway hydraulics, and structural stability.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body
        className="bg-[#07090E] text-slate-100 font-sans antialiased overflow-hidden selection:bg-cyan-500/30 selection:text-cyan-100"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
