// rider-app/src/screens/business/stock/StockAsOf.js
// SMART BIZNA RELEASE 5.5 build 2 step 3: how fresh the stock on this phone is.
import React from 'react';
import { Hint } from '../BizUI';
import { eatDateString } from '../../../offline/businessReportUtils';

export const asOfText = (iso) => {
  if (!iso) return 'Stock not yet shared from this phone. It is sent when there is internet.';
  const d = new Date(Date.parse(iso) + 3 * 3600000).toISOString();           // East Africa Time
  return `Stock as of ${eatDateString(Date.parse(iso))} ${d.slice(11, 16)}`;
};
export default function StockAsOf({ info }) {
  if (!info) return null;
  return <Hint>{asOfText(info.as_of)}{info.unsent ? ` · ${info.unsent} change${info.unsent === 1 ? '' : 's'} waiting to be sent` : ''}</Hint>;
}
