interface StatusConfig {
  color: string;
  text: string;
  icon: string;
}

interface ConnectionStatusProps {
  status: string;
}

export default function ConnectionStatus({ status }: ConnectionStatusProps) {
  const statusConfig: Record<string, StatusConfig> = {
    connected: {
      color: 'bg-green-500',
      text: 'Connected',
      icon: '✓',
    },
    connecting: {
      color: 'bg-yellow-500',
      text: 'Connecting...',
      icon: '⟳',
    },
    disconnected: {
      color: 'bg-red-500',
      text: 'Disconnected',
      icon: '✗',
    },
  };

  const config = statusConfig[status] || statusConfig.disconnected;

  return (
    <div className="text-text-secondary flex items-center space-x-2 text-xs font-medium">
      <div
        className={`h-2 w-2 ${config.color} rounded-full ${status === 'connecting' ? 'animate-pulse' : ''}`}
      ></div>
      <span>{config.text}</span>
    </div>
  );
}
