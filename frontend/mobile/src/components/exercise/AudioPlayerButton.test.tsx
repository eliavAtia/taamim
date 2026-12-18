import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { AudioPlayerButton, resolveAudioUrl } from './AudioPlayerButton';
import { API_BASE_URL } from '../../config/api';

const mockPlay = jest.fn();
const mockReplace = jest.fn();
const mockSeekTo = jest.fn().mockResolvedValue(undefined);

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  useAudioPlayer: jest.fn(),
  useAudioPlayerStatus: jest.fn(),
}));

describe('AudioPlayerButton', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useAudioPlayer as jest.Mock).mockReturnValue({
      play: mockPlay,
      replace: mockReplace,
      seekTo: mockSeekTo,
    });
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({
      playing: false,
      currentTime: 0,
      duration: 2.5,
      didJustFinish: false,
    });
  });

  it('resolves relative API audioUrl paths against API_BASE_URL with .mp3 extension', () => {
    const resolved = resolveAudioUrl('/audio/reference-recordings/taam-sound-maarich/file');
    expect(resolved).toBe(
      `${API_BASE_URL}/audio/reference-recordings/taam-sound-maarich/file.mp3`,
    );
    expect(resolved).toMatch(
      /^https?:\/\/.+\/audio\/reference-recordings\/taam-sound-maarich\/file\.mp3$/,
    );

    const absoluteUrl = 'https://cdn.example.com/cantor/atnah.mp3';
    expect(resolveAudioUrl(absoluteUrl)).toBe(absoluteUrl);
  });

  it('configures silent mode playback and triggers player.play() when pressed', async () => {
    const audioUrl = '/audio/reference-recordings/taam-sound-maarich/file';
    const onPress = jest.fn();

    const { getByLabelText } = await render(
      <AudioPlayerButton audioUrl={audioUrl} onPress={onPress} />,
    );

    expect(setAudioModeAsync).toHaveBeenCalledWith({
      playsInSilentMode: true,
      allowsRecording: false,
    });
    expect(useAudioPlayer).toHaveBeenCalledWith(
      `${API_BASE_URL}${audioUrl}.mp3`,
      { downloadFirst: true },
    );

    await fireEvent.press(getByLabelText('השמעת הקלטת הטעם'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(mockPlay).toHaveBeenCalledTimes(1);
  });

  it('awaits seekTo(0) before replaying when audio has finished', async () => {
    const callOrder: string[] = [];
    mockSeekTo.mockImplementationOnce(async () => {
      callOrder.push('seekTo');
    });
    mockPlay.mockImplementationOnce(() => {
      callOrder.push('play');
    });

    (useAudioPlayerStatus as jest.Mock).mockReturnValue({
      playing: false,
      currentTime: 2.5,
      duration: 2.5,
      didJustFinish: true,
    });

    const { getByLabelText } = await render(
      <AudioPlayerButton audioUrl="/audio/reference-recordings/taam-sound-atnah/file" />,
    );

    await fireEvent.press(getByLabelText('השמעת הקלטת הטעם'));

    expect(mockSeekTo).toHaveBeenCalledWith(0);
    expect(mockPlay).toHaveBeenCalledTimes(1);
    expect(callOrder).toEqual(['seekTo', 'play']);
  });

  it('stops the first contrast clip when the second starts', async () => {
    const first = { play: jest.fn(), pause: jest.fn() };
    const second = { play: jest.fn(), pause: jest.fn() };
    (useAudioPlayer as jest.Mock).mockImplementation((source: string) =>
      source.endsWith('first.m4a') ? first : second,
    );
    const playbackGroup = {};
    const { getByLabelText } = await render(
      <>
        <AudioPlayerButton audioUrl="/first.m4a" label="השמע א׳" playbackGroup={playbackGroup} />
        <AudioPlayerButton audioUrl="/second.m4a" label="השמע ב׳" playbackGroup={playbackGroup} />
      </>,
    );
    await fireEvent.press(getByLabelText('השמע א׳'));
    await fireEvent.press(getByLabelText('השמע ב׳'));
    expect(first.play).toHaveBeenCalledTimes(1);
    expect(first.pause).toHaveBeenCalledTimes(1);
    expect(second.play).toHaveBeenCalledTimes(1);
  });

  it('hides preload playback error before user taps play, shows it only on explicit failed attempt, and clears on audioUrl change', async () => {
    (useAudioPlayerStatus as jest.Mock).mockReturnValue({
      playing: false,
      currentTime: 0,
      duration: 0,
      error: 'Network preload failed',
    });

    const screen = await render(
      <AudioPlayerButton audioUrl="/audio/reference-recordings/taam-sound-maarich/file" />,
    );

    // Passive preload error must NEVER show before user explicitly taps Play
    expect(screen.queryByText('לא הצלחנו לטעון את ההקלטה')).toBeNull();

    // Explicit tap reveals the error if playback still has an error
    await fireEvent.press(screen.getByLabelText('השמעת הקלטת הטעם'));
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(screen.getByText('לא הצלחנו לטעון את ההקלטה')).toBeTruthy();

    // Switching exercises/audioUrl clears the previous error state until another tap fails
    await screen.rerender(
      <AudioPlayerButton audioUrl="/audio/reference-recordings/taam-sound-tarha/file" />,
    );
    expect(screen.queryByText('לא הצלחנו לטעון את ההקלטה')).toBeNull();
  });
});
