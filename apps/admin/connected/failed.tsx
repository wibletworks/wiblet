/** Only this part of a screen couldn’t be read. */
export const Failed = ({ what, read }: { what: string; read(): void }) => <p role="alert" className="wb-failed"><span>Can’t read {what} now.</span> <button type="button" className="wb-button" onClick={read}>Try again</button></p>;
