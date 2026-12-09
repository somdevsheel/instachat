import React, { useEffect, useMemo, useState } from 'react';
import {
  Users,
  Image,
  Film,
  CircleDot,
  Flag,
  ShieldAlert,
  TrendingUp,
  Clock,
} from 'lucide-react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend } from 'recharts';
import { dashboardApi, analyticsApi } from '../services/api';
import { DashboardStats, ProductOverview } from '../types';
import { LoadingState, StatusBadge, Avatar, PageHeader } from '../components/UI';
import { timeAgo, formatNumber, getReasonLabel } from '../utils/helpers';
import { useNavigate } from 'react-router-dom';
import { useTheme } from '../context/ThemeContext';

type SeriesSpec = { key: string; color: string; name: string };

function TrendChart({
  title,
  data,
  series,
  tooltipStyle,
}: {
  title: string;
  data: Array<Record<string, number | string>>;
  series: SeriesSpec[];
  tooltipStyle: React.CSSProperties;
}) {
  return (
    <div className="card">
      <div className="card-header">
        <h3 className="text-sm font-semibold text-heading">{title}</h3>
      </div>
      <div className="p-4 h-[220px]" role="img" aria-label={`${title} per day`}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data}>
            <defs>
              {series.map((s) => (
                <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.3} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0} />
                </linearGradient>
              ))}
            </defs>
            <XAxis
              dataKey="day"
              tickFormatter={(v: string) => v.split('-').slice(1).join('/')}
              tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              minTickGap={16}
            />
            <YAxis hide allowDecimals={false} />
            <Tooltip contentStyle={tooltipStyle} labelFormatter={(v) => `Date: ${v}`} />
            {series.length > 1 && <Legend wrapperStyle={{ fontSize: 11 }} />}
            {series.map((s) => (
              <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={s.color} fill={`url(#grad-${s.key})`} strokeWidth={2} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function RankList({ title, rows }: { title: string; rows: Array<[string, number]> }) {
  const max = Math.max(1, ...rows.map((r) => r[1]));
  return (
    <div className="card">
      <div className="card-header">
        <h3 className="text-sm font-semibold text-heading">{title}</h3>
      </div>
      <ul className="p-4 space-y-2">
        {rows.length === 0 && <li className="text-xs text-muted">No data yet</li>}
        {rows.map(([label, value]) => (
          <li key={label} className="text-xs">
            <div className="flex justify-between mb-1">
              <span className="text-heading">{label}</span>
              <span className="text-muted">{formatNumber(value)}</span>
            </div>
            <div className="h-1.5 rounded bg-hover">
              <div className="h-1.5 rounded bg-blue-500" style={{ width: `${(value / max) * 100}%` }} />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function DashboardPage() {
  const [data, setData] = useState<DashboardStats | null>(null);
  const [overview, setOverview] = useState<ProductOverview | null>(null);
  const [days, setDays] = useState(30);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const { theme } = useTheme();

  useEffect(() => {
    dashboardApi
      .getStats()
      .then((res) => setData(res.data.data))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    analyticsApi
      .getOverview(days)
      .then((res) => setOverview(res.data.data))
      .catch(console.error);
  }, [days]);

  const rows = useMemo(() => {
    if (!overview) return [];
    const { series } = overview;
    return series.days.map((day, i) => ({
      day,
      activeUsers: series.activeUsers[i],
      signups: series.signups[i],
      posts: series.posts[i],
      reels: series.reels[i],
      reports: series.reports[i],
      reportsReviewed: series.reportsReviewed[i],
    }));
  }, [overview]);

  if (loading) return <LoadingState text="Loading dashboard..." />;
  if (!data) return null;

  const { stats } = data;

  const statCards = [
    { label: 'Total Users', value: stats.totalUsers, icon: Users, color: 'blue', sub: `+${stats.newUsersToday} today` },
    { label: 'Total Posts', value: stats.totalPosts, icon: Image, color: 'green', sub: `+${stats.newPostsToday} today` },
    { label: 'Total Reels', value: stats.totalReels, icon: Film, color: 'purple' },
    { label: 'Active Stories', value: stats.totalStories, icon: CircleDot, color: 'orange' },
    { label: 'Pending Reports', value: stats.pendingReports, icon: Flag, color: 'red', sub: `${stats.totalReports} total` },
    { label: 'Banned Users', value: stats.bannedUsers, icon: ShieldAlert, color: 'pink' },
  ];

  const tooltipStyle = {
    background: theme === 'dark' ? '#1a1a1a' : '#ffffff',
    border: `1px solid ${theme === 'dark' ? '#2e2e2e' : '#dee2e6'}`,
    borderRadius: 8,
    fontSize: 12,
    color: theme === 'dark' ? '#d4d4d4' : '#333333',
  };

  return (
    <div>
      <PageHeader title="Dashboard" subtitle="Overview of your platform" />

      {/* Stat Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {statCards.map((card, i) => (
          <div
            key={card.label}
            className={`stat-card ${card.color} animate-fade-in`}
            style={{ animationDelay: `${i * 50}ms` }}
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-muted text-xs font-medium mb-1">{card.label}</p>
                <p className="text-2xl font-display font-bold text-heading">
                  {formatNumber(card.value)}
                </p>
                {card.sub && (
                  <p className="text-muted text-xs mt-1 flex items-center gap-1">
                    <TrendingUp className="w-3 h-3" /> {card.sub}
                  </p>
                )}
              </div>
              <div className="w-10 h-10 rounded-lg bg-hover flex items-center justify-center">
                <card.icon className="w-5 h-5 text-muted" />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Activity over time (GET /admin/analytics) */}
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-heading">Activity over time</h2>
        <div className="flex gap-1" role="group" aria-label="Period">
          {[7, 30, 90].map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={days === d}
              onClick={() => setDays(d)}
              className={`btn text-xs py-1 px-3 ${days === d ? 'btn-primary' : 'btn-ghost'}`}
            >
              {d} days
            </button>
          ))}
        </div>
      </div>

      {overview && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
            {[
              { label: 'Daily active', value: overview.activeUsers.dau },
              { label: 'Weekly active', value: overview.activeUsers.wau },
              { label: 'Monthly active', value: overview.activeUsers.mau },
              { label: 'Stickiness (DAU/MAU)', value: `${overview.activeUsers.stickiness}%` },
            ].map((c) => (
              <div key={c.label} className="stat-card blue">
                <p className="text-muted text-xs font-medium mb-1">{c.label}</p>
                <p className="text-2xl font-display font-bold text-heading">
                  {typeof c.value === 'number' ? formatNumber(c.value) : c.value}
                </p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 mb-4">
            <TrendChart title="Active users" data={rows} series={[{ key: 'activeUsers', color: '#0095f6', name: 'Active users' }]} tooltipStyle={tooltipStyle} />
            <TrendChart title="Signups" data={rows} series={[{ key: 'signups', color: '#8b5cf6', name: 'Signups' }]} tooltipStyle={tooltipStyle} />
            <TrendChart
              title="Content created"
              data={rows}
              series={[
                { key: 'posts', color: '#2ecc71', name: 'Posts' },
                { key: 'reels', color: '#f59e0b', name: 'Reels' },
              ]}
              tooltipStyle={tooltipStyle}
            />
            <TrendChart
              title="Reports: filed vs reviewed"
              data={rows}
              series={[
                { key: 'reports', color: '#ef4444', name: 'Filed' },
                { key: 'reportsReviewed', color: '#22c55e', name: 'Reviewed' },
              ]}
              tooltipStyle={tooltipStyle}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-8">
            <RankList title="Users by platform" rows={overview.platforms.map((p) => [p.platform, p.users])} />
            <RankList title="Top screens" rows={overview.topScreens.map((s) => [s.screen, s.views])} />
            <RankList title="Events" rows={overview.events.slice(0, 10).map((e) => [e.name, e.count])} />
          </div>
        </>
      )}

      {/* Recent Reports */}
      <div className="card">
        <div className="card-header flex items-center justify-between">
          <h3 className="text-sm font-semibold text-heading flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted" />
            Recent Reports
          </h3>
          <button onClick={() => navigate('/reports')} className="text-xs text-accent-blue hover:underline">
            View all
          </button>
        </div>
        <div className="divide-y" style={{ borderColor: 'var(--border-secondary)' }}>
          {data.recentReports.length === 0 ? (
            <div className="py-8 text-center text-muted text-sm">No pending reports</div>
          ) : (
            data.recentReports.map((report) => (
              <div
                key={report._id}
                className="flex items-center gap-4 px-5 py-3 hover:bg-hover cursor-pointer transition-colors"
                onClick={() => navigate('/reports')}
              >
                <Avatar src={report.reporter?.profilePicture} name={report.reporter?.username || 'auto'} size="sm" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm text-heading">
                    <span className="font-medium">{report.reporter ? `@${report.reporter.username}` : 'Automatic scan'}</span>{' '}
                    reported a <span className="text-accent-blue">{report.targetType}</span>
                  </p>
                  <p className="text-xs text-muted">{getReasonLabel(report.reason)} · {timeAgo(report.createdAt)}</p>
                </div>
                <StatusBadge status={report.status} />
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}