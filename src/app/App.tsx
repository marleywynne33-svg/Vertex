import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';
import { Checks } from '../lab/Checks.tsx';
import { Timing } from '../timing/Timing.tsx';
import { Film } from './Film.tsx';
import { Home } from './Home.tsx';
import { Mark } from './Mark.tsx';
import { Review, type Take } from './Review.tsx';

type Screen = { name: 'home' } | { name: 'film' } | { name: 'review'; take: Take } | { name: 'jump'; id: string } | { name: 'checks' } | { name: 'timing' };

export function App() {
  const [screen, setScreen] = useState<Screen>({ name: 'home' });
  const [newVersion, setNewVersion] = useState(false);
  const update = useRef<((reload?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    update.current = registerSW({ onNeedRefresh: () => setNewVersion(true) });
  }, []);
  useEffect(() => {
    scrollTo(0, 0);
  }, [screen]);

  const home = () => setScreen({ name: 'home' });
  const film = () => setScreen({ name: 'film' });
  switch (screen.name) {
    case 'film':
      return <Film onBack={home} onFilmed={(take) => setScreen({ name: 'review', take })} />;
    case 'review':
      return <Review take={screen.take} onKept={(id) => setScreen({ name: 'jump', id })} onRedo={film} onDelete={home} />;
    case 'jump':
      return <Mark key={screen.id} id={screen.id} onBack={home} onNewJump={film} />;
    case 'checks':
      return <Checks onBack={home} />;
    case 'timing':
      return <Timing onBack={home} />;
    default:
      // An update is only offered here, so it can never interrupt filming or an unsaved video.
      return (
        <Home
          onNewJump={film}
          onOpen={(id) => setScreen({ name: 'jump', id })}
          onTiming={() => setScreen({ name: 'timing' })}
          onChecks={() => setScreen({ name: 'checks' })}
          onUpdate={newVersion ? () => void update.current?.(true) : null}
        />
      );
  }
}
