import React from 'react';
import { Link } from 'react-router-dom';
import { FaArrowRight, FaMapMarkerAlt } from 'react-icons/fa';
import CarSilhouette from './CarSilhouette';
import SaveCarButton from './SaveCarButton';
import { formatPKR, transmissionLabel, fuelLabel } from '../lib/format';

/** Listing card for one exact new-car variant (data from GET /api/catalog/cars). */
function VariantCard({ car }) {
    const { offers, price } = car;
    const href = `/cars/${car.slug}`;
    const title = `${car.brand.name} ${car.model.name} ${car.variant_name}`;

    return (
        <article className="variant-card">
            <div className="variant-media">
                {car.image_url
                    ? <img src={car.image_url} alt={title} loading="lazy" />
                    : <CarSilhouette bodyType={car.model.body_type} />}
                <div className="media-badges">
                    {offers.best_score !== null
                        ? <span className="score-pill" title="Best Deal Score among current offers">{Math.round(offers.best_score)}<small>/100</small></span>
                        : <span className="score-pill muted">No offers</span>}
                    <span className="media-badges-right">
                        {offers.has_demo && <span className="badge badge-demo">DEMO</span>}
                        <SaveCarButton carId={car.id} carName={`${car.model.name} ${car.variant_name}`} />
                    </span>
                </div>
            </div>

            <div className="variant-body">
                <div>
                    <div className="variant-kicker">{car.brand.name} · {car.model.name} · {car.model_year}</div>
                    <h3 className="variant-title"><Link to={href}>{car.variant_name}</Link></h3>
                </div>

                <div className="spec-chips">
                    {car.engine && <span className="chip">{car.engine}</span>}
                    <span className="chip">{transmissionLabel(car.transmission)}</span>
                    <span className="chip">{fuelLabel(car.fuel_type)}</span>
                </div>

                <div className="price-rows">
                    <div className="price-row">
                        <span className="k">Ex-factory{price.is_demo ? ' (demo)' : ''}</span>
                        <span className="v">{formatPKR(price.ex_factory, 'Not published')}</span>
                    </div>
                    <div className="price-row">
                        <span className="k">Lowest complete offer</span>
                        <span className="v strong">
                            {offers.lowest_total !== null
                                ? formatPKR(offers.lowest_total)
                                : offers.count ? <small>Costs not fully disclosed</small> : <small>—</small>}
                        </span>
                    </div>
                </div>

                <div className="variant-foot">
                    <span className="meta">
                        {offers.count} offer{offers.count === 1 ? '' : 's'}
                        {offers.cities.length > 0 && <> · <FaMapMarkerAlt style={{ fontSize: '0.7rem' }} /> {offers.cities.join(', ')}</>}
                    </span>
                    <Link to={href} className="btn btn-sm btn-primary" aria-label={`View deals for ${title}`}>
                        View deals <FaArrowRight style={{ fontSize: '0.7rem' }} />
                    </Link>
                </div>
            </div>
        </article>
    );
}

export function VariantCardSkeleton() {
    return (
        <div className="skeleton-card" aria-hidden="true">
            <div className="skeleton skeleton-img" />
            <div className="skeleton-body">
                <div className="skeleton skeleton-meta-sm" />
                <div className="skeleton skeleton-title" />
                <div className="skeleton skeleton-meta" />
                <div className="skeleton skeleton-price" />
            </div>
        </div>
    );
}

export default VariantCard;
