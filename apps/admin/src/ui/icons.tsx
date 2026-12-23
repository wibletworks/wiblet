const Icon = ({ d }: { d: string }) => <svg className="wb-icon" viewBox="0 0 16 16" aria-hidden="true"><path d={d} /></svg>;
export const CalendarIcon = () => <Icon d="M2.5 4h11v9.5h-11zM2.5 7h11M5.5 2v3M10.5 2v3" />;
export const PreviousIcon = () => <Icon d="M10 3 5 8l5 5" />;
export const NextIcon = () => <Icon d="m6 3 5 5-5 5" />;
