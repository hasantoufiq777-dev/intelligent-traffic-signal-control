// My profile: your account, the car registered in your name, and how you drive.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { PageSkeleton } from '../components/AppShell.jsx';
import DriverProfile from '../components/DriverProfile.jsx';
import { useLive } from '../hooks/useLiveSocket.js';
import { tripRoute } from '../lib/roads.js';

/** Show the signed-in driver's profile and recorded driving results. */
export default function Profile() {
  const { myDrive, network } = useLive();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    api.profile().then((d) => { setData(d); setError(null); }).catch((e) => setError(e.message));
  }, [myDrive?.active]); // reload when a drive of mine starts or ends

  if (error) return <div className="notice error" role="alert">{error}</div>;
  if (!data) return <PageSkeleton />;
  return <DriverProfile data={data} self route={(a, b) => tripRoute(network, a, b)} />;
}
