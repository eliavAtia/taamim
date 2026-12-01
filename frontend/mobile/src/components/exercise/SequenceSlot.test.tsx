import React from 'react';
import { render } from '@testing-library/react-native';
import { SequenceSlot } from './SequenceSlot';
import { API_BASE_URL } from '../../config/api';

describe('SequenceSlot', () => {
  it('renders [ ? ] placeholder when isPlaceholder is true', async () => {
    const { getByText, getByLabelText } = await render(
      <SequenceSlot isPlaceholder status="empty" />,
    );

    expect(getByText('[ ? ]')).toBeTruthy();
    expect(getByLabelText('טעם חסר ברצף')).toBeTruthy();
  });

  it('renders isolated symbol image without plain text label for known tropes', async () => {
    const { queryByText, toJSON, getByLabelText } = await render(
      <SequenceSlot label="מאריך" status="filled" disabled />,
    );

    expect(getByLabelText('מאריך')).toBeTruthy();
    expect(queryByText('[מאריך]')).toBeNull();
    expect(queryByText('מאריך')).toBeNull();
    const tree = JSON.stringify(toJSON());
    expect(tree).toContain('"type":"Image"');
    expect(tree).toContain('"width":44');
    expect(tree).toContain('"height":34');
  });

  it('renders symbol image when target slot is filled with selected trope', async () => {
    const { queryByText, toJSON } = await render(
      <SequenceSlot label="סוף פסוק" isPlaceholder={false} status="correct" />,
    );

    expect(queryByText('[ ? ]')).toBeNull();
    expect(queryByText('[סוף פסוק]')).toBeNull();
    expect(JSON.stringify(toJSON())).toContain('"type":"Image"');
  });

  it('resolves hybrid remote symbolImage URLs against API_BASE_URL', async () => {
    const { toJSON } = await render(
      <SequenceSlot
        label="טעם מותאם"
        symbolImage="/taamim/images/symbol/custom.png"
        status="filled"
      />,
    );

    expect(JSON.stringify(toJSON())).toContain(
      `${API_BASE_URL}/taamim/images/symbol/custom.png`,
    );
  });
});
