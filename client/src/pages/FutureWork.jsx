import { Link } from 'react-router-dom';

const features = [
  ['Additional signal controllers', 'Evaluate fixed-time, adaptive and congestion-aware signals against Queue levelling (PVANET) across more traffic levels and network layouts. The archive includes earlier fully connected tests.'],
  ['Ambulance priority and routing', 'Evaluate temporary signal priority for emergency vehicles and test route selection when traffic is congested or a road is closed.'],
  ['Vehicle-to-vehicle relay', 'Test whether equipped cars forwarding ambulance alerts improve delivery when roadside units are out of range or messages are lost.'],
  ['Fuel-saving routes', 'Evaluate routes chosen for estimated fuel use. The live Eco Driving page continues to offer speed advice and fuel-use estimates along the current route.'],
  ['Incident detection and reporting', 'Evaluate road-closure detection from connected vehicles and review how driver reports are verified and applied.'],
  ['Work zones', 'Evaluate alternating one-way traffic through a shared lane, including clearance checks and fairness between the two directions.'],
];

/** Document the research features reserved for a future release of the live application. */
export default function FutureWork() {
  return (
    <article className="docs-body">
      <section className="card">
        <h2>Research extensions</h2>
        <p>The live application focuses on Queue levelling (PVANET), traffic monitoring and Eco Driving. The following prototypes are reserved for future evaluation.</p>
        <p><Link to="/results">View recorded experiment results</Link> ? <Link to="/ga">View offline optimisation</Link></p>
      </section>
      {features.map(([title, description]) => (
        <section className="card" key={title}>
          <h2>{title}</h2>
          <p>{description}</p>
        </section>
      ))}
    </article>
  );
}
