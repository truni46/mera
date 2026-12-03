import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';

interface ModeSelectorProps {
  mode: string;
  onChange: (mode: string) => void;
}

export default function ModeSelector({ mode, onChange }: ModeSelectorProps) {
  return (
    <Tabs value={mode} onValueChange={onChange}>
      <TabsList className="w-full">
        <TabsTrigger value="streaming" className="flex-1">
          Streaming
        </TabsTrigger>
        <TabsTrigger value="websocket" className="flex-1">
          WebSocket
        </TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
