// admin-console/src/pages/canteen/Units.jsx
import React from 'react';
import SimpleCatalogue from './SimpleCatalogue';
import { listUnits, createUnit, updateUnit } from '../../api/canteen';

export default function Units() {
  return (
    <SimpleCatalogue title="Units" noun="unit" intro="How items are counted and sold, for example Piece, Packet, Bottle, Cup. A unit that is switched off stays on old records."
      fetchAll={listUnits} create={createUnit} update={updateUnit} extraField={{ key: 'short_name', label: 'Short name (optional)' }} />
  );
}
