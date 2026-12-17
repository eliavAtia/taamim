import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { TropeCard } from './TropeCard';
import { getTropeAssets, resolveHybridImageSource } from '../../constants/tropeAssets';
import { buildExerciseBank, CURRICULUM_UNITS, getTropeSign } from '../../utils/lessonBuilder';
import { API_BASE_URL } from '../../config/api';

describe('TropeCard & TropeAssets', () => {
  it('resolves valid symbol and word assets for all curriculum tropes including sof-pasuk (.png)', () => {
    const allTropes = CURRICULUM_UNITS.flatMap((unit) => unit.tropes);

    for (const tropeName of allTropes) {
      const assets = getTropeAssets(tropeName);
      expect(assets).toBeDefined();
      expect(assets?.symbol).toBeDefined();
      expect(assets?.word).toBeDefined();
    }

    const sofPasukAssets = getTropeAssets('סוף פסוק');
    expect(sofPasukAssets?.symbol).toBeDefined();
    expect(sofPasukAssets?.word).toBeDefined();
  });

  it('renders trope name and symbol image when graphic asset exists (md size)', async () => {
    const { getByText, toJSON } = await render(
      <TropeCard name="זרקא" />,
    );

    expect(getByText('זרקא')).toBeTruthy();
    expect(JSON.stringify(toJSON())).toContain('"type":"Image"');
  });

  it('renders the word image with explicit numeric dimensions in lg INTRO mode', async () => {
    const expectedWordAsset = getTropeAssets('מאריך')?.word;
    const { getByText, toJSON } = await render(
      <TropeCard name="מאריך" size="lg" status="selected" />,
    );

    expect(getByText('מאריך')).toBeTruthy();
    const treeJson = JSON.stringify(toJSON());
    expect(treeJson).toContain('"type":"Image"');
    expect(treeJson).toContain('"width":220');
    expect(treeJson).toContain('"height":92');
    expect(expectedWordAsset).toBeDefined();
  });

  it('renders sof-pasuk symbol (.png) cleanly in symbolOnly mode', async () => {
    const { queryByText, toJSON } = await render(
      <TropeCard name="סוף פסוק" size="md" displayMode="symbolOnly" />,
    );

    expect(queryByText('סוף פסוק')).toBeNull();
    expect(JSON.stringify(toJSON())).toContain('"type":"Image"');
  });

  it('renders NFC-normalized Unicode cantillation text when no graphic asset exists', async () => {
    const rawSign = 'בְּרֵאשִׁית\u0598';
    const { getByText } = await render(
      <TropeCard name="טעם לבדיקה" sign={rawSign} />,
    );

    expect(getByText('טעם לבדיקה')).toBeTruthy();
    expect(getByText(rawSign.normalize('NFC'))).toBeTruthy();
  });

  it('calls onPress when pressed and ignores presses when disabled', async () => {
    const onPress = jest.fn();
    const { getByText, rerender } = await render(
      <TropeCard name="אתנחתא" sign={'שָׁמַיִם\u0591'} onPress={onPress} />,
    );

    await fireEvent.press(getByText('אתנחתא'));
    expect(onPress).toHaveBeenCalledTimes(1);

    await rerender(
      <TropeCard name="אתנחתא" sign={'שָׁמַיִם\u0591'} onPress={onPress} disabled />,
    );

    await fireEvent.press(getByText('אתנחתא'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('supports nameOnly, symbolOnly, and wordOnly display modes', async () => {
    const sign = 'אֱלֹהִים\u0592'.normalize('NFC');
    const { getByText, queryByText, rerender, toJSON } = await render(
      <TropeCard name="טעם לבדיקה" sign={sign} displayMode="nameOnly" />,
    );

    expect(getByText('טעם לבדיקה')).toBeTruthy();
    expect(queryByText(sign)).toBeNull();

    await rerender(
      <TropeCard name="טעם לבדיקה" sign={sign} displayMode="symbolOnly" />,
    );

    expect(queryByText('טעם לבדיקה')).toBeNull();
    expect(getByText(sign)).toBeTruthy();

    await rerender(
      <TropeCard name="אתנח" displayMode="wordOnly" />,
    );

    expect(queryByText('אתנח')).toBeNull();
    expect(JSON.stringify(toJSON())).toContain('"type":"Image"');
  });

  it('supports hybrid local and remote wordImageUrl sources', async () => {
    expect(
      resolveHybridImageSource('/taamim/images/word/22_maarich_1_word_HD.png', API_BASE_URL),
    ).toEqual({
      uri: `${API_BASE_URL}/taamim/images/word/22_maarich_1_word_HD.png`,
    });

    expect(resolveHybridImageSource('https://cdn.example.com/verse.png', API_BASE_URL)).toEqual({
      uri: 'https://cdn.example.com/verse.png',
    });

    const { toJSON } = await render(
      <TropeCard
        name="מאריך"
        size="lg"
        wordImageUrl="/taamim/images/word/22_maarich_1_word_HD.png"
      />,
    );

    expect(JSON.stringify(toJSON())).toContain(
      `${API_BASE_URL}/taamim/images/word/22_maarich_1_word_HD.png`,
    );
  });

  it('builds LISTEN_CHOOSE_SYMBOL reverse-mode exercises in the exercise bank', () => {
    const bank = buildExerciseBank();
    const listenExercises = bank.filter((ex) => ex.kind === 'LISTEN_CHOOSE_SYMBOL');
    expect(listenExercises.length).toBeGreaterThan(0);
    expect(listenExercises[0].stage).toBe(2);
  });

  it('falls back from failed remote wordImageUrl to local word asset and hides word container if local also fails', async () => {
    const localWordAsset = getTropeAssets('מאריך')?.word;
    const { getByTestId, queryByTestId } = await render(
      <TropeCard
        name="מאריך"
        size="lg"
        wordImageUrl="/taamim/images/word/missing.png"
      />,
    );

    const initialWordImg = getByTestId('trope-word-image');
    expect(initialWordImg.props.source).toEqual({
      uri: `${API_BASE_URL}/taamim/images/word/missing.png`,
    });

    await fireEvent(initialWordImg, 'error');
    const fallbackWordImg = getByTestId('trope-word-image');
    expect(fallbackWordImg.props.source).toEqual(localWordAsset);

    await fireEvent(fallbackWordImg, 'error');
    expect(queryByTestId('trope-word-image')).toBeNull();
  });

  it('falls back from failed symbol image to NFC-normalized Unicode cantillation sign', async () => {
    const { getByTestId, queryByTestId, getByText } = await render(
      <TropeCard name="מאריך" size="md" displayMode="symbolOnly" />,
    );

    const symbolImg = getByTestId('trope-symbol-image');
    await fireEvent(symbolImg, 'error');

    expect(queryByTestId('trope-symbol-image')).toBeNull();
    expect(getByText(getTropeSign('מאריך'))).toBeTruthy();
  });

  it('resolves instant inline base64 PNG symbol assets and Unicode signs for all curriculum, DB, and legacy alias names', () => {
    const seededAndAliasNames = [
      ...CURRICULUM_UNITS.flatMap((unit) => unit.tropes),
      'מאריך',
      'טרחא',
      'תרחא',
      'זקף קטון',
      'שני גרישין',
      'רביע',
      'תלישא',
      'תלשא',
      'סוף פסוק',
      'פסק',
      'קדמא שופר מהופך',
      'תרסא',
      'דרגא תביר',
      'מאריך טרחא אתנח',
      'מאריך טרחא סוף פסוק',
    ];

    for (const tropeName of seededAndAliasNames) {
      const assets = getTropeAssets(tropeName);
      expect(assets).toBeDefined();
      expect(assets?.symbol).toEqual({
        uri: expect.stringMatching(/^data:image\/png;base64,/),
      });
      expect(getTropeSign(tropeName).length).toBeGreaterThan(0);
    }
  });

  it('never renders a blank card even for an unknown trope name in symbolOnly mode', async () => {
    const { getByTestId, queryByText } = await render(
      <TropeCard name="טעם לא מוכר" size="md" displayMode="symbolOnly" />,
    );

    expect(getByTestId('trope-symbol-fallback')).toBeTruthy();
    expect(queryByText('טעם לא מוכר')).toBeNull();
  });
});
