import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { userApi, INSIGHT_PERIODS, INSIGHT_METRICS, changeLabel, formatCount } from '@instachat/shared';
import Tabs from '../components/community/Tabs.jsx';

const PERIODS = INSIGHT_PERIODS;
const METRICS = INSIGHT_METRICS;
const fmt = formatCount;

function DailyBars({ days, values, label }) {
  const max = Math.max(1, ...values);
  return (
    <figure className="insights-chart">
      <div className="insights-bars" role="img" aria-label={`${label} per day`}>
        {values.map((v, i) => (
          <div
            key={days[i]}
            className="insights-bar"
            style={{ height: `${Math.max(2, (v / max) * 100)}%` }}
            title={`${days[i]}: ${v}`}
          />
        ))}
      </div>
      <figcaption className="insights-axis">
        <span>{days[0]}</span>
        <span>{days[days.length - 1]}</span>
      </figcaption>
      {/* Screen readers get the numbers as a table. */}
      <table className="sr-only">
        <caption>{label} per day</caption>
        <tbody>
          {days.map((d, i) => (
            <tr key={d}>
              <th scope="row">{d}</th>
              <td>{values[i]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export default function InsightsPage() {
  const [days, setDays] = useState(7);
  const [metric, setMetric] = useState('profileViews');
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setError('');
    userApi
      .getMyInsights(days)
      .then((res) => alive && setData(res.data))
      .catch(() => alive && setError("Couldn't load your insights. Try again in a moment."));
    return () => {
      alive = false;
    };
  }, [days]);

  const current = useMemo(() => METRICS.find((m) => m.key === metric), [metric]);

  return (
    <div className="insights-page">
      <h2 className="page-title">Insights</h2>
      <Tabs options={PERIODS} value={days} onChange={setDays} label="Period" />

      {error && <p className="auth-error" role="alert">{error}</p>}
      {!data && !error && <div className="centered-message">Loading…</div>}

      {data && (
        <>
          <section className="insights-summary" aria-label="Overview">
            <div className="insights-stat">
              <span className="insights-stat-value">{fmt(data.followersCount)}</span>
              <span className="insights-stat-label">Followers</span>
            </div>
            <div className="insights-stat">
              <span className="insights-stat-value">{data.engagementRate}%</span>
              <span className="insights-stat-label">Engagement rate</span>
            </div>
            <div className="insights-stat">
              <span className="insights-stat-value">{fmt(data.contentInPeriod)}</span>
              <span className="insights-stat-label">Posts &amp; reels shared</span>
            </div>
            <div className="insights-stat">
              <span className="insights-stat-value">{fmt(data.totals.unfollows)}</span>
              <span className="insights-stat-label">Unfollows</span>
            </div>
          </section>

          <section className="insights-metrics" aria-label="Last period compared with the one before">
            {METRICS.map((m) => (
              <button
                key={m.key}
                type="button"
                className={`insights-metric ${metric === m.key ? 'active' : ''}`}
                aria-pressed={metric === m.key}
                onClick={() => setMetric(m.key)}
              >
                <span className="insights-stat-value">{fmt(data.totals[m.key])}</span>
                <span className="insights-stat-label">{m.label}</span>
                <span className="insights-change">{changeLabel(data.totals[m.key], data.previous[m.key])}</span>
              </button>
            ))}
          </section>

          <DailyBars days={data.series.days} values={data.series[metric]} label={current.label} />

          <section aria-label="Top content">
            <h3 className="insights-heading">Top content this period</h3>
            {data.topContent.length === 0 ? (
              <p className="insights-empty">No likes on your posts or reels in this period yet.</p>
            ) : (
              <ol className="insights-top">
                {data.topContent.map((c) => (
                  <li key={c._id}>
                    <Link to={c.kind === 'reel' ? `/reel/${c._id}` : `/p/${c._id}`} className="insights-top-item">
                      {c.thumbnail && c.mediaType === 'image' ? (
                        <img src={c.thumbnail} alt="" loading="lazy" />
                      ) : (
                        <span className="insights-top-kind">{c.kind === 'reel' ? 'Reel' : 'Post'}</span>
                      )}
                      <span className="insights-top-caption">{c.caption || 'Untitled'}</span>
                      <span className="insights-top-stats">
                        +{fmt(c.likesInPeriod)} likes · {fmt(c.commentsCount)} comments
                        {c.viewsCount !== undefined ? ` · ${fmt(c.viewsCount)} views` : ''}
                      </span>
                    </Link>
                  </li>
                ))}
              </ol>
            )}
          </section>
          <p className="insights-note">
            Days are in UTC. Views count each viewer once per reel and don't include your own.
          </p>
        </>
      )}
    </div>
  );
}
