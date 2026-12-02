import { embedUrl, youtubeSearchUrl } from './video';

describe('embedUrl – samo poznati servisi idu u iframe (P18)', () => {
  it('YouTube: watch, youtu.be, shorts, embed → youtube-nocookie', () => {
    const yt = 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0&playsinline=1';
    expect(embedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toBe(yt);
    expect(embedUrl('https://youtu.be/dQw4w9WgXcQ?si=abc')).toBe(yt);
    expect(embedUrl('https://youtube.com/shorts/dQw4w9WgXcQ')).toBe(yt);
    expect(embedUrl('https://m.youtube.com/embed/dQw4w9WgXcQ')).toBe(yt);
  });

  it('Vimeo, Loom, Dailymotion', () => {
    expect(embedUrl('https://vimeo.com/123456789')).toBe('https://player.vimeo.com/video/123456789');
    expect(embedUrl('https://www.loom.com/share/abcdef1234')).toBe('https://www.loom.com/embed/abcdef1234');
    expect(embedUrl('https://www.dailymotion.com/video/x8abcd1_some-title')).toBe(
      'https://www.dailymotion.com/embed/video/x8abcd1',
    );
    expect(embedUrl('https://dai.ly/x8abcd1')).toBe('https://www.dailymotion.com/embed/video/x8abcd1');
  });

  it('nepoznato ili sumnjivo → null (prikazuje se samo kao link)', () => {
    expect(embedUrl('https://example.com/video.mp4')).toBeNull();
    expect(embedUrl('javascript:alert(1)')).toBeNull();
    expect(embedUrl('https://evil.com/?v=youtube.com')).toBeNull();
    expect(embedUrl('https://www.youtube.com/watch?v=<script>')).toBeNull();
    expect(embedUrl('nije link')).toBeNull();
    expect(embedUrl(null)).toBeNull();
  });

  it('YouTube pretraga za vežbu', () => {
    expect(youtubeSearchUrl('Bulgarian Split Squat')).toBe(
      'https://www.youtube.com/results?search_query=Bulgarian%20Split%20Squat%20exercise',
    );
  });
});
