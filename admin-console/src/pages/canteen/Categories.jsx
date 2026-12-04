// admin-console/src/pages/canteen/Categories.jsx
import React from 'react';
import SimpleCatalogue from './SimpleCatalogue';
import { listCategories, createCategory, updateCategory } from '../../api/canteen';

export default function Categories() {
  return (
    <SimpleCatalogue title="Categories" noun="category" intro="Groups of items, for example Snacks, Drinks, Stationery. Categories can also be blocked for a student."
      fetchAll={listCategories} create={createCategory} update={updateCategory} />
  );
}
