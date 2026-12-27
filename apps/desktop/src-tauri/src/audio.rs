//! Ephemeral audio capture. Samples are metered and handed to transcription
//! through a bounded in-memory channel: nothing here writes audio.

use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample};
use serde::Serialize;
use tokio::sync::mpsc::Sender;

use crate::stt::SAMPLE_RATE;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceName {
    Microphone,
    System,
}

#[derive(Default)]
struct Meter {
    level: AtomicU32,
    frames: AtomicU64,
    error: Mutex<Option<String>>,
}

impl Meter {
    /// Records the loudness (RMS) of one block of samples.
    fn push(&self, samples: impl ExactSizeIterator<Item = f32>) {
        let count = samples.len();
        if count == 0 {
            return;
        }
        let square: f32 = samples.map(|sample| sample * sample).sum();
        let level = (square / count as f32).sqrt().min(1.0);
        self.level.store(level.to_bits(), Ordering::Relaxed);
        self.frames.fetch_add(count as u64, Ordering::Relaxed);
    }

    fn fail(&self, error: String) {
        self.level.store(0, Ordering::Relaxed);
        *self.error.lock().unwrap() = Some(error);
    }
}

#[derive(Serialize)]
pub struct SourceStatus {
    pub name: SourceName,
    pub level: f32,
    pub frames: u64,
    pub error: Option<String>,
}

#[derive(Serialize)]
pub struct CaptureStatus {
    pub running: bool,
    pub mock: bool,
    pub sources: Vec<SourceStatus>,
}

impl CaptureStatus {
    pub fn idle(mock: bool) -> Self {
        Self {
            running: false,
            mock,
            sources: Vec::new(),
        }
    }
}

/// Keeps a source running until dropped.
enum Stream {
    Device(#[allow(dead_code)] cpal::Stream),
    Mock(Arc<AtomicBool>),
}

impl Drop for Stream {
    fn drop(&mut self) {
        if let Stream::Mock(stopped) = self {
            stopped.store(true, Ordering::Relaxed);
        }
    }
}

/// Converts interleaved device audio to 16 kHz mono.
struct Resampler {
    channels: usize,
    rate: u32,
    sum: f32,
    count: u32,
    position: u32,
}

impl Resampler {
    fn new(channels: u16, rate: u32) -> Self {
        Self {
            channels: usize::from(channels.max(1)),
            rate,
            sum: 0.0,
            count: 0,
            position: 0,
        }
    }

    fn convert(&mut self, samples: impl Iterator<Item = f32>) -> Vec<f32> {
        let mut output = Vec::new();
        let mut frame = 0.0;
        for (index, sample) in samples.enumerate() {
            frame += sample;
            if (index + 1) % self.channels != 0 {
                continue;
            }
            self.sum += frame / self.channels as f32;
            frame = 0.0;
            self.count += 1;
            self.position += SAMPLE_RATE;
            if self.position >= self.rate {
                let value = self.sum / self.count as f32;
                while self.position >= self.rate {
                    self.position -= self.rate;
                    output.push(value);
                }
                (self.sum, self.count) = (0.0, 0);
            }
        }
        output
    }
}

/// Where a source's audio goes.
type Sink = Sender<Vec<f32>>;

// Dropping a block is better than stalling the audio thread.
fn deliver(meter: &Meter, sink: &Sink, block: Vec<f32>) {
    meter.push(block.iter().copied());
    if !block.is_empty() {
        let _ = sink.try_send(block);
    }
}

pub fn mock_enabled() -> bool {
    std::env::var("RIGOUR_AUDIO").is_ok_and(|value| value == "mock")
}

// A 440 Hz tone in 20 ms blocks: two seconds on, one second off.
fn mock_stream(meter: Arc<Meter>, sink: Sink) -> Stream {
    let stopped = Arc::new(AtomicBool::new(false));
    let signal = stopped.clone();
    thread::spawn(move || {
        let mut count = 0u32;
        while !signal.load(Ordering::Relaxed) {
            let amplitude = if count % 150 < 100 { 0.25 } else { 0.0 };
            let block = (0..320).map(|index| {
                let time = ((count % 50) * 320 + index) as f32 / SAMPLE_RATE as f32;
                (time * 440.0 * std::f32::consts::TAU).sin() * amplitude
            });
            deliver(&meter, &sink, block.collect());
            count = count.wrapping_add(1);
            thread::sleep(Duration::from_millis(20));
        }
    });
    Stream::Mock(stopped)
}

fn input_stream<T>(
    device: &cpal::Device,
    config: cpal::StreamConfig,
    meter: Arc<Meter>,
    sink: Sink,
) -> Result<cpal::Stream, cpal::Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let errors = meter.clone();
    let mut resampler = Resampler::new(config.channels, config.sample_rate);
    device.build_input_stream(
        config,
        move |data: &[T], _: &_| {
            let block = resampler.convert(data.iter().map(|&s| s.to_sample::<f32>()));
            deliver(&meter, &sink, block);
        },
        move |error: cpal::Error| match error.kind() {
            // The stream carries on after these.
            cpal::ErrorKind::Xrun
            | cpal::ErrorKind::DeviceChanged
            | cpal::ErrorKind::RealtimeDenied => {}
            _ => errors.fail(error.to_string()),
        },
        None,
    )
}

fn device_stream(name: SourceName, meter: Arc<Meter>, sink: Sink) -> Result<Stream, String> {
    let host = cpal::default_host();
    let (device, config) = match name {
        SourceName::Microphone => {
            let device = host.default_input_device().ok_or("No microphone found.")?;
            let config = device.default_input_config();
            (device, config)
        }
        // Recording an output device taps what it plays (macOS 14.6+).
        SourceName::System => {
            if !cfg!(target_os = "macos") {
                return Err("System audio capture needs macOS 14.6 or later.".into());
            }
            let device = host
                .default_output_device()
                .ok_or("No audio output found.")?;
            // cpal would record such a device's microphone instead.
            if device.supports_input() {
                return Err("System audio cannot be captured from this output device. Choose another output.".into());
            }
            let config = device.default_output_config();
            (device, config)
        }
    };
    let config = config.map_err(|error| error.to_string())?;
    let format = config.sample_format();
    let config = config.into();
    let stream = match format {
        SampleFormat::F32 => input_stream::<f32>(&device, config, meter, sink),
        SampleFormat::I16 => input_stream::<i16>(&device, config, meter, sink),
        SampleFormat::I32 => input_stream::<i32>(&device, config, meter, sink),
        SampleFormat::U16 => input_stream::<u16>(&device, config, meter, sink),
        _ => return Err(format!("Unsupported sample format {format}.")),
    }
    .map_err(|error| error.to_string())?;
    stream.play().map_err(|error| error.to_string())?;
    Ok(Stream::Device(stream))
}

pub struct Capture {
    mock: bool,
    sources: Vec<(SourceName, Arc<Meter>, Option<Stream>)>,
}

impl Capture {
    /// Starts both sources. One failing leaves the other running.
    pub fn start(mock: bool, mut sink: impl FnMut(SourceName) -> Sink) -> Self {
        let sources = [SourceName::Microphone, SourceName::System]
            .map(|name| {
                let sink = sink(name);
                let meter = Arc::new(Meter::default());
                let stream = if mock {
                    Ok(mock_stream(meter.clone(), sink))
                } else {
                    device_stream(name, meter.clone(), sink)
                };
                let stream = stream.map_err(|error| meter.fail(error)).ok();
                (name, meter, stream)
            })
            .into();
        Self { mock, sources }
    }

    pub fn status(&self) -> CaptureStatus {
        CaptureStatus {
            running: self.sources.iter().any(|(_, _, stream)| stream.is_some()),
            mock: self.mock,
            sources: self
                .sources
                .iter()
                .map(|(name, meter, _)| SourceStatus {
                    name: *name,
                    level: f32::from_bits(meter.level.load(Ordering::Relaxed)),
                    frames: meter.frames.load(Ordering::Relaxed),
                    error: meter.error.lock().unwrap().clone(),
                })
                .collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::sync::mpsc;

    #[test]
    fn mock_capture_meters_both_sources_and_stops() {
        let mut receivers = Vec::new();
        let capture = Capture::start(true, |_| {
            let (send, receive) = mpsc::channel(64);
            receivers.push(receive);
            send
        });
        thread::sleep(Duration::from_millis(100));
        let status = capture.status();
        assert!(status.running && status.mock);
        for source in &status.sources {
            assert!(source.frames >= 320);
            assert!((source.level - 0.177).abs() < 0.01);
            assert!(source.error.is_none());
        }
        let meter = capture.sources[0].1.clone();
        drop(capture);
        thread::sleep(Duration::from_millis(60));
        let frames = meter.frames.load(Ordering::Relaxed);
        thread::sleep(Duration::from_millis(60));
        assert_eq!(meter.frames.load(Ordering::Relaxed), frames);
        for receive in &mut receivers {
            assert_eq!(receive.try_recv().unwrap().len(), 320);
            while receive.try_recv().is_ok() {}
            // Stopping releases the channel, which ends transcription.
            assert!(receive.is_closed());
        }
    }

    #[test]
    fn resamples_device_audio_to_16_khz_mono() {
        let mut resampler = Resampler::new(2, 48_000);
        let stereo = [1.0, 0.0].repeat(4_800);
        let mono = resampler.convert(stereo.into_iter());
        assert_eq!(mono.len(), 1_600);
        assert!(mono.iter().all(|sample| (sample - 0.5).abs() < 1e-6));
        let mut resampler = Resampler::new(1, 44_100);
        let total: usize = (0..100)
            .map(|_| resampler.convert([0.0; 441].into_iter()).len())
            .sum();
        assert_eq!(total, 16_000);
    }

    #[test]
    fn meter_clears_its_level_on_failure() {
        let meter = Meter::default();
        meter.push([1.0, -1.0].into_iter());
        meter.push(std::iter::empty());
        assert_eq!(f32::from_bits(meter.level.load(Ordering::Relaxed)), 1.0);
        meter.fail("Gone".into());
        assert_eq!(meter.level.load(Ordering::Relaxed), 0);
    }
}
