export type RunnerTool = {
  id: string
  name: string
  version: string
  description: string
  category: string
  command: string
  risk: "Low" | "Medium" | "High"
  enabled: boolean
}

export const runnerTools: RunnerTool[] = [
  { id: "0trace", name: "0trace", version: "1.5", description: "A hop enumeration tool", category: "Network", command: "0trace --target <host>", risk: "Medium", enabled: false },
  { id: "amass", name: "Amass", version: "1.4.0", description: "DNS subdomain enumeration and attack surface discovery", category: "Recon", command: "amass enum -d <domain>", risk: "Medium", enabled: false },
  { id: "arp-scan", name: "arp-scan", version: "1.9", description: "Discover and fingerprint IP hosts on the local network", category: "Network", command: "arp-scan --localnet", risk: "High", enabled: false },
  { id: "binwalk", name: "binwalk", version: "2.0.1", description: "Inspect an uploaded local file for embedded signatures", category: "Forensics", command: "binwalk -- <uploaded file>", risk: "Low", enabled: true },
  { id: "cewl", name: "cewl", version: "4.3", description: "Generate custom word lists from a website", category: "Password Audit", command: "cewl <url> -w words.txt", risk: "Medium", enabled: false },
  { id: "checksec", name: "checksec", version: "1.5", description: "Check security features in an uploaded local binary", category: "System Audit", command: "checksec --file=<uploaded file>", risk: "Low", enabled: true },
  { id: "nmap", name: "nmap", version: "7.94", description: "Network discovery and security auditing", category: "Network", command: "nmap -sV <target>", risk: "High", enabled: false },
  { id: "sublist3r", name: "sublist3r", version: "1.0", description: "Enumerate subdomains for penetration testers", category: "Recon", command: "sublist3r -d <domain>", risk: "Medium", enabled: false },
]

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024
