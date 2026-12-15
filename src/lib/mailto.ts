/**
 * A `mailto:` link (RFC 6068) to `to`, its subject and body written: each encoded, the body's line
 * breaks as CRLF. The holder's mail app opens it with the mail written; no file can go with it.
 */
export function mailtoLink(to: string, subject: string, body: string): string {
  const text = body.replace(/\r?\n/g, "\r\n");
  const query = `subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`;
  return `mailto:${to}?${query}`;
}
