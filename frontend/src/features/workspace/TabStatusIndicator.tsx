import type { TabStatusTone } from './activeIndicators';

export interface TabStatusIndicatorProps {
  readonly tone: TabStatusTone;
}

export function TabStatusIndicator({ tone }: TabStatusIndicatorProps) {
  if (tone === 'none') {
    return null;
  }
  if (tone === 'urgent') {
    return (
      <span className="pl-ws-tab-dot is-urgent" aria-hidden="true">
        !
      </span>
    );
  }
  return <span className="pl-ws-tab-dot is-active" aria-hidden="true" />;
}
