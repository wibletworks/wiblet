/** A screen for someone who isn’t in yet. */
export function Door({ title, children }: { title: string; children: React.ReactNode }) {
  return <div className="wb-app wb-door"><main><h1>{title}</h1>{children}</main></div>;
}
