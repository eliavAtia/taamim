import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import { SequenceSlot } from './SequenceSlot';
import { API_BASE_URL } from '../../config/api';
import { getTropeAssets } from '../../constants/tropeAssets';
import { getTropeSign } from '../../utils/lessonBuilder';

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

  it('falls back from failed remote/local symbolImage to NFC-normalized Unicode sign', async () => {
    const localSymbolAsset = getTropeAssets('מאריך')?.symbol;
    const { getByTestId, queryByTestId, getByText } = await render(
      <SequenceSlot
        label="מאריך"
        symbolImage="/taamim/images/symbol/missing.png"
        status="filled"
      />,
    );

    const remoteImg = getByTestId('sequence-slot-symbol-image');
    expect(remoteImg.props.source).toEqual({
      uri: `${API_BASE_URL}/taamim/images/symbol/missing.png`,
    });

    await fireEvent(remoteImg, 'error');
    const localImg = getByTestId('sequence-slot-symbol-image');
    expect(localImg.props.source).toEqual(localSymbolAsset);

    await fireEvent(localImg, 'error');
    expect(queryByTestId('sequence-slot-symbol-image')).toBeNull();
    expect(getByText(getTropeSign('מאריך'))).toBeTruthy();
  });
});
