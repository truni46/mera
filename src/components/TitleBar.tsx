interface TitleBarProps {
  title: string;
  isNew?: boolean;
}

export default function TitleBar({ title, isNew }: TitleBarProps) {
  return (
    <div className="shrink-0 rounded-t-2xl border border-b-0 border-gray-200 bg-white px-6 py-3 pt-10 pl-12">
      {!isNew && <h2 className="text-text-primary text-xl font-semibold">{title}</h2>}
    </div>
  );
}
