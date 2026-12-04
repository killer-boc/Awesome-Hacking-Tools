import type { Metadata, Viewport } from "next"

export const metadata: Metadata = { title: "Awesome Hacking Tools — Offline Analysis", description: "Analyze local files using approved tools in an isolated offline runner." }
export const viewport: Viewport = { width: "device-width", initialScale: 1, maximumScale: 1, themeColor: "#0b0d0e" }
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en" className="app-root"><body>{children}</body></html> }
