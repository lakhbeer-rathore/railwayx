ALTER TABLE trains ADD COLUMN reference_number text UNIQUE;
ALTER TABLE train_stations ADD COLUMN distance_km integer CHECK (distance_km >= 0);
CREATE INDEX idx_train_stations_station_route ON train_stations (station_id, train_id, sequence);
CREATE TABLE railwayx_reference_import (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    checksum text NOT NULL,
    summary jsonb NOT NULL
);
