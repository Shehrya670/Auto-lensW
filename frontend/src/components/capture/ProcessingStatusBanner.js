import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { FaCheckCircle, FaClock, FaExclamationTriangle, FaRedo, FaSpinner } from 'react-icons/fa';
import api from '../../api';

/**
 * Live Cloud AI Processing Pipeline Status Banner (FR-PIPE-01 – FR-PIPE-06)
 * Polls GET /api/vehicles/:id/processing while queued/running and shows per-stage
 * progress, graceful degradation warnings, SLA telemetry, and Retry controls.
 */
function ProcessingStatusBanner({ vehicleId, vehicleSlug, initialJob = null }) {
    const [job, setJob] = useState(initialJob);
    const [loading, setLoading] = useState(!initialJob);
    const [retrying, setRetrying] = useState(false);
    const [error, setError] = useState('');

    const fetchStatus = useCallback(async () => {
        if (!vehicleId) return;
        try {
            const res = await api.get(`/vehicles/${vehicleId}/processing`);
            if (res.data?.job) setJob(res.data.job);
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Could not load processing status');
        } finally {
            setLoading(false);
        }
    }, [vehicleId]);

    useEffect(() => {
        if (!initialJob) fetchStatus();
    }, [initialJob, fetchStatus]);

    useEffect(() => {
        if (!job || (job.status !== 'queued' && job.status !== 'running')) return undefined;
        const id = setInterval(fetchStatus, 2500);
        return () => clearInterval(id);
    }, [job, fetchStatus]);

    const handleRetry = async () => {
        setRetrying(true);
        try {
            const res = await api.post(`/vehicles/${vehicleId}/processing/retry`, {
                studio_mode: job?.studio_mode || 'none',
                plate_mode: job?.plate_mode || 'blur',
            });
            if (res.data?.job) setJob(res.data.job);
            setError('');
        } catch (err) {
            setError(err.response?.data?.error || 'Retry failed');
        } finally {
            setRetrying(false);
        }
    };

    if (loading) {
        return (
            <div className="pipeline-banner" role="status">
                <FaSpinner className="spin-icon" /> Loading AI processing status…
            </div>
        );
    }

    if (!job) return null;

    const isFinished = job.status === 'completed' || job.status === 'completed_degraded';
    const isFailed = job.status === 'failed';
    const durationSec = job.total_duration_ms != null ? Math.max(1, Math.round(job.total_duration_ms / 1000)) : null;

    return (
        <section className={`pipeline-banner pipeline-${job.status}`} aria-label="AI Processing Pipeline Status">
            <div className="pipeline-head">
                <div>
                    <strong>
                        {isFinished && <FaCheckCircle />}
                        {isFailed && <FaExclamationTriangle />}
                        {!isFinished && !isFailed && <FaClock />}{' '}
                        AI Processing Pipeline — {job.status.replace('_', ' ')}
                    </strong>
                    {durationSec !== null && (
                        <span className="pipeline-sla">
                            Completed in {durationSec}s {job.within_sla !== false ? '(Within 5-min SLA)' : '(Exceeded SLA)'}
                        </span>
                    )}
                </div>
                <span className="pipeline-pct">{job.progress_pct ?? 0}%</span>
            </div>

            <div className="upload-progress-track" role="progressbar" aria-valuenow={job.progress_pct ?? 0} aria-valuemin="0" aria-valuemax="100">
                <div className="upload-progress-fill" style={{ width: `${job.progress_pct ?? 0}%` }} />
            </div>

            {Array.isArray(job.stages) && job.stages.length > 0 && (
                <ul className="pipeline-stage-list">
                    {job.stages.map((s) => (
                        <li key={s.stage_name} className={`stage-row stage-${s.status}`}>
                            <span>{s.label || s.stage_name}</span>
                            <span className="stage-badge">{s.status}</span>
                        </li>
                    ))}
                </ul>
            )}

            {job.error_summary && (
                <p className="pipeline-note">{job.error_summary}</p>
            )}
            {error && <p className="pipeline-note">{error}</p>}

            <div className="pipeline-actions">
                {isFinished && vehicleSlug && (
                    <Link to={`/car/${vehicleSlug}`} className="btn btn-primary btn-sm">
                        Open 3D Showroom
                    </Link>
                )}
                {(isFailed || job.status === 'completed_degraded') && (
                    <button type="button" className="btn btn-outline btn-sm" onClick={handleRetry} disabled={retrying}>
                        <FaRedo /> {retrying ? 'Retrying…' : 'Retry Processing'}
                    </button>
                )}
            </div>
        </section>
    );
}

export default ProcessingStatusBanner;
