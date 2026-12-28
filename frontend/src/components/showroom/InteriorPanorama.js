import React, { useRef, useState } from 'react';
import { FaRedo, FaSearchPlus, FaSearchMinus, FaCar } from 'react-icons/fa';

function InteriorPanorama({ interior, vehicleTitle = 'Vehicle', onReturnExterior }) {
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const [zoom, setZoom] = useState(1.15);
    const [dragging, setDragging] = useState(false);
    const dragRef = useRef({ active: false, startX: 0, startY: 0, originX: 0, originY: 0 });

    if (!interior) return null;

    const onPointerDown = (e) => {
        if (e.target.closest('button')) return;
        setDragging(true);
        dragRef.current = {
            active: true,
            startX: e.clientX,
            startY: e.clientY,
            originX: offset.x,
            originY: offset.y,
        };
        if (e.currentTarget.setPointerCapture) {
            try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
        }
    };

    const onPointerMove = (e) => {
        if (!dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.startX;
        const dy = e.clientY - dragRef.current.startY;
        setOffset({
            x: Math.max(-220, Math.min(220, dragRef.current.originX + dx)),
            y: Math.max(-90, Math.min(90, dragRef.current.originY + dy)),
        });
    };

    const onPointerUp = () => {
        dragRef.current.active = false;
        setDragging(false);
    };

    const adjustZoom = (next) => {
        setZoom(Math.min(2.5, Math.max(1, Math.round(next * 100) / 100)));
    };

    const resetView = () => {
        setOffset({ x: 0, y: 0 });
        setZoom(1.15);
    };

    return (
        <div className="spinner-stage">
            <div
                className={`spinner-viewport${dragging ? ' dragging' : ''}`}
                role="region"
                aria-label={`${vehicleTitle} 360 degree interior cabin panorama`}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
            >
                <div
                    className="spinner-media-layer"
                    style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${zoom})` }}
                >
                    <img
                        src={interior.panorama_url}
                        alt={`${vehicleTitle} 360° interior cabin view`}
                        draggable={false}
                        className="spinner-frame-img"
                    />
                </div>

                <div className="spinner-hud-top">
                    <span className="spinner-pill accent">360° Interior Cabin</span>
                </div>

                <div className="spinner-controls">
                    <button type="button" className="btn btn-primary btn-sm" onClick={onReturnExterior}>
                        <FaCar aria-hidden="true" /> Exterior 360°
                    </button>

                    <span className="spinner-hint">Drag to look around the cabin</span>

                    <div className="spinner-btn-group">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => adjustZoom(zoom - 0.25)} disabled={zoom <= 1} aria-label="Zoom out interior">
                            <FaSearchMinus aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => adjustZoom(zoom + 0.25)} disabled={zoom >= 2.5} aria-label="Zoom in interior">
                            <FaSearchPlus aria-hidden="true" />
                        </button>
                        <button type="button" className="btn btn-outline btn-sm" onClick={resetView} aria-label="Reset cabin view">
                            <FaRedo aria-hidden="true" />
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default InteriorPanorama;

