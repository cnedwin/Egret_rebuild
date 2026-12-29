// SPDX-License-Identifier: Apache-2.0
//! The names WebGPU gives its enumerations, features and limits, beside what
//! wgpu calls them. The script side looks a name up once and then passes its
//! place in the table, so both sides read one list.
use wgpu::TextureFormat as F;

pub const FORMATS: &[(&str, F)] = &[
    ("r8unorm", F::R8Unorm), ("r8snorm", F::R8Snorm), ("r8uint", F::R8Uint), ("r8sint", F::R8Sint),
    ("r16uint", F::R16Uint), ("r16sint", F::R16Sint), ("r16float", F::R16Float),
    ("rg8unorm", F::Rg8Unorm), ("rg8snorm", F::Rg8Snorm), ("rg8uint", F::Rg8Uint), ("rg8sint", F::Rg8Sint),
    ("r32uint", F::R32Uint), ("r32sint", F::R32Sint), ("r32float", F::R32Float),
    ("rg16uint", F::Rg16Uint), ("rg16sint", F::Rg16Sint), ("rg16float", F::Rg16Float),
    ("rgba8unorm", F::Rgba8Unorm), ("rgba8unorm-srgb", F::Rgba8UnormSrgb), ("rgba8snorm", F::Rgba8Snorm),
    ("rgba8uint", F::Rgba8Uint), ("rgba8sint", F::Rgba8Sint),
    ("bgra8unorm", F::Bgra8Unorm), ("bgra8unorm-srgb", F::Bgra8UnormSrgb),
    ("rgb9e5ufloat", F::Rgb9e5Ufloat), ("rgb10a2uint", F::Rgb10a2Uint), ("rgb10a2unorm", F::Rgb10a2Unorm),
    ("rg11b10ufloat", F::Rg11b10Ufloat),
    ("rg32uint", F::Rg32Uint), ("rg32sint", F::Rg32Sint), ("rg32float", F::Rg32Float),
    ("rgba16uint", F::Rgba16Uint), ("rgba16sint", F::Rgba16Sint), ("rgba16float", F::Rgba16Float),
    ("rgba32uint", F::Rgba32Uint), ("rgba32sint", F::Rgba32Sint), ("rgba32float", F::Rgba32Float),
    ("stencil8", F::Stencil8), ("depth16unorm", F::Depth16Unorm), ("depth24plus", F::Depth24Plus),
    ("depth24plus-stencil8", F::Depth24PlusStencil8), ("depth32float", F::Depth32Float),
    ("depth32float-stencil8", F::Depth32FloatStencil8),
    ("bc1-rgba-unorm", F::Bc1RgbaUnorm), ("bc1-rgba-unorm-srgb", F::Bc1RgbaUnormSrgb),
    ("bc2-rgba-unorm", F::Bc2RgbaUnorm), ("bc2-rgba-unorm-srgb", F::Bc2RgbaUnormSrgb),
    ("bc3-rgba-unorm", F::Bc3RgbaUnorm), ("bc3-rgba-unorm-srgb", F::Bc3RgbaUnormSrgb),
    ("bc4-r-unorm", F::Bc4RUnorm), ("bc4-r-snorm", F::Bc4RSnorm), ("bc5-rg-unorm", F::Bc5RgUnorm), ("bc5-rg-snorm", F::Bc5RgSnorm),
    ("bc6h-rgb-ufloat", F::Bc6hRgbUfloat), ("bc6h-rgb-float", F::Bc6hRgbFloat),
    ("bc7-rgba-unorm", F::Bc7RgbaUnorm), ("bc7-rgba-unorm-srgb", F::Bc7RgbaUnormSrgb),
    ("etc2-rgb8unorm", F::Etc2Rgb8Unorm), ("etc2-rgb8unorm-srgb", F::Etc2Rgb8UnormSrgb),
    ("etc2-rgb8a1unorm", F::Etc2Rgb8A1Unorm), ("etc2-rgb8a1unorm-srgb", F::Etc2Rgb8A1UnormSrgb),
    ("etc2-rgba8unorm", F::Etc2Rgba8Unorm), ("etc2-rgba8unorm-srgb", F::Etc2Rgba8UnormSrgb),
    ("astc-4x4-unorm", F::Astc { block: wgpu::AstcBlock::B4x4, channel: wgpu::AstcChannel::Unorm }),
    ("astc-4x4-unorm-srgb", F::Astc { block: wgpu::AstcBlock::B4x4, channel: wgpu::AstcChannel::UnormSrgb }),
];

pub const DIMENSIONS: &[(&str, wgpu::TextureDimension)] =
    &[("1d", wgpu::TextureDimension::D1), ("2d", wgpu::TextureDimension::D2), ("3d", wgpu::TextureDimension::D3)];
pub const VIEW_DIMENSIONS: &[(&str, wgpu::TextureViewDimension)] = &[
    ("1d", wgpu::TextureViewDimension::D1), ("2d", wgpu::TextureViewDimension::D2),
    ("2d-array", wgpu::TextureViewDimension::D2Array), ("cube", wgpu::TextureViewDimension::Cube),
    ("cube-array", wgpu::TextureViewDimension::CubeArray), ("3d", wgpu::TextureViewDimension::D3),
];
pub const ASPECTS: &[(&str, wgpu::TextureAspect)] = &[
    ("all", wgpu::TextureAspect::All), ("depth-only", wgpu::TextureAspect::DepthOnly),
    ("stencil-only", wgpu::TextureAspect::StencilOnly),
];
pub const ADDRESS_MODES: &[(&str, wgpu::AddressMode)] = &[
    ("clamp-to-edge", wgpu::AddressMode::ClampToEdge), ("repeat", wgpu::AddressMode::Repeat),
    ("mirror-repeat", wgpu::AddressMode::MirrorRepeat),
];
pub const FILTERS: &[(&str, wgpu::FilterMode)] =
    &[("nearest", wgpu::FilterMode::Nearest), ("linear", wgpu::FilterMode::Linear)];
pub const COMPARES: &[(&str, wgpu::CompareFunction)] = &[
    ("never", wgpu::CompareFunction::Never), ("less", wgpu::CompareFunction::Less),
    ("equal", wgpu::CompareFunction::Equal), ("less-equal", wgpu::CompareFunction::LessEqual),
    ("greater", wgpu::CompareFunction::Greater), ("not-equal", wgpu::CompareFunction::NotEqual),
    ("greater-equal", wgpu::CompareFunction::GreaterEqual), ("always", wgpu::CompareFunction::Always),
];
pub const BUFFER_TYPES: &[(&str, wgpu::BufferBindingType)] = &[
    ("uniform", wgpu::BufferBindingType::Uniform),
    ("storage", wgpu::BufferBindingType::Storage { read_only: false }),
    ("read-only-storage", wgpu::BufferBindingType::Storage { read_only: true }),
];
pub const SAMPLER_TYPES: &[(&str, wgpu::SamplerBindingType)] = &[
    ("filtering", wgpu::SamplerBindingType::Filtering), ("non-filtering", wgpu::SamplerBindingType::NonFiltering),
    ("comparison", wgpu::SamplerBindingType::Comparison),
];
pub const SAMPLE_TYPES: &[(&str, wgpu::TextureSampleType)] = &[
    ("float", wgpu::TextureSampleType::Float { filterable: true }),
    ("unfilterable-float", wgpu::TextureSampleType::Float { filterable: false }),
    ("depth", wgpu::TextureSampleType::Depth), ("sint", wgpu::TextureSampleType::Sint), ("uint", wgpu::TextureSampleType::Uint),
];
pub const TOPOLOGIES: &[(&str, wgpu::PrimitiveTopology)] = &[
    ("point-list", wgpu::PrimitiveTopology::PointList), ("line-list", wgpu::PrimitiveTopology::LineList),
    ("line-strip", wgpu::PrimitiveTopology::LineStrip), ("triangle-list", wgpu::PrimitiveTopology::TriangleList),
    ("triangle-strip", wgpu::PrimitiveTopology::TriangleStrip),
];
pub const INDEX_FORMATS: &[(&str, wgpu::IndexFormat)] =
    &[("uint16", wgpu::IndexFormat::Uint16), ("uint32", wgpu::IndexFormat::Uint32)];
pub const FRONT_FACES: &[(&str, wgpu::FrontFace)] = &[("ccw", wgpu::FrontFace::Ccw), ("cw", wgpu::FrontFace::Cw)];
pub const CULL_MODES: &[(&str, Option<wgpu::Face>)] =
    &[("none", None), ("front", Some(wgpu::Face::Front)), ("back", Some(wgpu::Face::Back))];
pub const STEP_MODES: &[(&str, wgpu::VertexStepMode)] =
    &[("vertex", wgpu::VertexStepMode::Vertex), ("instance", wgpu::VertexStepMode::Instance)];
pub const VERTEX_FORMATS: &[(&str, wgpu::VertexFormat)] = &[
    ("uint8", wgpu::VertexFormat::Uint8), ("uint8x2", wgpu::VertexFormat::Uint8x2), ("uint8x4", wgpu::VertexFormat::Uint8x4),
    ("sint8", wgpu::VertexFormat::Sint8), ("sint8x2", wgpu::VertexFormat::Sint8x2), ("sint8x4", wgpu::VertexFormat::Sint8x4),
    ("unorm8", wgpu::VertexFormat::Unorm8), ("unorm8x2", wgpu::VertexFormat::Unorm8x2), ("unorm8x4", wgpu::VertexFormat::Unorm8x4),
    ("snorm8", wgpu::VertexFormat::Snorm8), ("snorm8x2", wgpu::VertexFormat::Snorm8x2), ("snorm8x4", wgpu::VertexFormat::Snorm8x4),
    ("uint16", wgpu::VertexFormat::Uint16), ("uint16x2", wgpu::VertexFormat::Uint16x2), ("uint16x4", wgpu::VertexFormat::Uint16x4),
    ("sint16", wgpu::VertexFormat::Sint16), ("sint16x2", wgpu::VertexFormat::Sint16x2), ("sint16x4", wgpu::VertexFormat::Sint16x4),
    ("unorm16", wgpu::VertexFormat::Unorm16), ("unorm16x2", wgpu::VertexFormat::Unorm16x2), ("unorm16x4", wgpu::VertexFormat::Unorm16x4),
    ("snorm16", wgpu::VertexFormat::Snorm16), ("snorm16x2", wgpu::VertexFormat::Snorm16x2), ("snorm16x4", wgpu::VertexFormat::Snorm16x4),
    ("float16", wgpu::VertexFormat::Float16), ("float16x2", wgpu::VertexFormat::Float16x2), ("float16x4", wgpu::VertexFormat::Float16x4),
    ("float32", wgpu::VertexFormat::Float32), ("float32x2", wgpu::VertexFormat::Float32x2), ("float32x3", wgpu::VertexFormat::Float32x3),
    ("float32x4", wgpu::VertexFormat::Float32x4),
    ("uint32", wgpu::VertexFormat::Uint32), ("uint32x2", wgpu::VertexFormat::Uint32x2), ("uint32x3", wgpu::VertexFormat::Uint32x3),
    ("uint32x4", wgpu::VertexFormat::Uint32x4),
    ("sint32", wgpu::VertexFormat::Sint32), ("sint32x2", wgpu::VertexFormat::Sint32x2), ("sint32x3", wgpu::VertexFormat::Sint32x3),
    ("sint32x4", wgpu::VertexFormat::Sint32x4),
    ("unorm10-10-10-2", wgpu::VertexFormat::Unorm10_10_10_2), ("unorm8x4-bgra", wgpu::VertexFormat::Unorm8x4Bgra),
];
pub const BLEND_FACTORS: &[(&str, wgpu::BlendFactor)] = &[
    ("zero", wgpu::BlendFactor::Zero), ("one", wgpu::BlendFactor::One), ("src", wgpu::BlendFactor::Src),
    ("one-minus-src", wgpu::BlendFactor::OneMinusSrc), ("src-alpha", wgpu::BlendFactor::SrcAlpha),
    ("one-minus-src-alpha", wgpu::BlendFactor::OneMinusSrcAlpha), ("dst", wgpu::BlendFactor::Dst),
    ("one-minus-dst", wgpu::BlendFactor::OneMinusDst), ("dst-alpha", wgpu::BlendFactor::DstAlpha),
    ("one-minus-dst-alpha", wgpu::BlendFactor::OneMinusDstAlpha), ("src-alpha-saturated", wgpu::BlendFactor::SrcAlphaSaturated),
];
pub const BLEND_OPERATIONS: &[(&str, wgpu::BlendOperation)] = &[
    ("add", wgpu::BlendOperation::Add), ("subtract", wgpu::BlendOperation::Subtract),
    ("reverse-subtract", wgpu::BlendOperation::ReverseSubtract), ("min", wgpu::BlendOperation::Min),
    ("max", wgpu::BlendOperation::Max),
];
pub const ERROR_FILTERS: &[(&str, wgpu::ErrorFilter)] = &[
    ("validation", wgpu::ErrorFilter::Validation), ("out-of-memory", wgpu::ErrorFilter::OutOfMemory),
    ("internal", wgpu::ErrorFilter::Internal),
];

/// The optional features a script may ask for. Others of WebGPU would need
/// calls that this binding does not have.
pub const FEATURES: &[(&str, wgpu::Features)] = &[
    ("depth-clip-control", wgpu::Features::DEPTH_CLIP_CONTROL),
    ("float32-filterable", wgpu::Features::FLOAT32_FILTERABLE),
    ("rg11b10ufloat-renderable", wgpu::Features::RG11B10UFLOAT_RENDERABLE),
    ("texture-compression-astc", wgpu::Features::TEXTURE_COMPRESSION_ASTC),
    ("texture-compression-bc", wgpu::Features::TEXTURE_COMPRESSION_BC),
    ("texture-compression-etc2", wgpu::Features::TEXTURE_COMPRESSION_ETC2),
    ("timestamp-query", wgpu::Features::TIMESTAMP_QUERY),
];

macro_rules! limits {
    ($($name:literal => $field:ident),* $(,)?) => {
        /// Every limit that a page can read, by its name there.
        pub fn limits(limits: &wgpu::Limits) -> Vec<(&'static str, f64)> {
            vec![$(($name, limits.$field as f64)),*]
        }
        /// Asks for a limit by its name; false where there is none of that name.
        pub fn set_limit(limits: &mut wgpu::Limits, name: &str, value: f64) -> bool {
            match name {
                $($name => limits.$field = value as _,)*
                _ => return false,
            }
            true
        }
    };
}
limits!(
    "maxTextureDimension1D" => max_texture_dimension_1d,
    "maxTextureDimension2D" => max_texture_dimension_2d,
    "maxTextureDimension3D" => max_texture_dimension_3d,
    "maxTextureArrayLayers" => max_texture_array_layers,
    "maxBindGroups" => max_bind_groups,
    "maxBindGroupsPlusVertexBuffers" => max_bind_groups_plus_vertex_buffers,
    "maxBindingsPerBindGroup" => max_bindings_per_bind_group,
    "maxDynamicUniformBuffersPerPipelineLayout" => max_dynamic_uniform_buffers_per_pipeline_layout,
    "maxDynamicStorageBuffersPerPipelineLayout" => max_dynamic_storage_buffers_per_pipeline_layout,
    "maxSampledTexturesPerShaderStage" => max_sampled_textures_per_shader_stage,
    "maxSamplersPerShaderStage" => max_samplers_per_shader_stage,
    "maxStorageBuffersPerShaderStage" => max_storage_buffers_per_shader_stage,
    "maxStorageBuffersInVertexStage" => max_storage_buffers_in_vertex_stage,
    "maxStorageBuffersInFragmentStage" => max_storage_buffers_in_fragment_stage,
    "maxStorageTexturesPerShaderStage" => max_storage_textures_per_shader_stage,
    "maxUniformBuffersPerShaderStage" => max_uniform_buffers_per_shader_stage,
    "maxUniformBufferBindingSize" => max_uniform_buffer_binding_size,
    "maxStorageBufferBindingSize" => max_storage_buffer_binding_size,
    "minUniformBufferOffsetAlignment" => min_uniform_buffer_offset_alignment,
    "minStorageBufferOffsetAlignment" => min_storage_buffer_offset_alignment,
    "maxVertexBuffers" => max_vertex_buffers,
    "maxBufferSize" => max_buffer_size,
    "maxVertexAttributes" => max_vertex_attributes,
    "maxVertexBufferArrayStride" => max_vertex_buffer_array_stride,
    "maxInterStageShaderVariables" => max_inter_stage_shader_variables,
    "maxColorAttachments" => max_color_attachments,
    "maxColorAttachmentBytesPerSample" => max_color_attachment_bytes_per_sample,
);

/// The entry a script named by its place in a table.
pub fn at<T: Copy>(table: &[(&str, T)], index: i64, what: &str) -> Result<T, String> {
    usize::try_from(index).ok().and_then(|index| table.get(index)).map(|(_, value)| *value)
        .ok_or_else(|| format!("no {what} number {index}"))
}

/// The buffer usages that a script gives as the bits of WebGPU.
pub fn buffer_usage(bits: u32) -> Result<wgpu::BufferUsages, String> {
    use wgpu::BufferUsages as U;
    let known = [U::MAP_READ, U::MAP_WRITE, U::COPY_SRC, U::COPY_DST, U::INDEX, U::VERTEX, U::UNIFORM, U::STORAGE,
        U::INDIRECT, U::QUERY_RESOLVE];
    usage(bits, U::empty(), &known, "GPUBufferUsage")
}

pub fn texture_usage(bits: u32) -> Result<wgpu::TextureUsages, String> {
    use wgpu::TextureUsages as U;
    let known = [U::COPY_SRC, U::COPY_DST, U::TEXTURE_BINDING, U::STORAGE_BINDING, U::RENDER_ATTACHMENT];
    usage(bits, U::empty(), &known, "GPUTextureUsage")
}

pub fn stages(bits: u32) -> Result<wgpu::ShaderStages, String> {
    use wgpu::ShaderStages as U;
    usage(bits, U::empty(), &[U::VERTEX, U::FRAGMENT, U::COMPUTE], "GPUShaderStage")
}

/// `known` holds the flags in the order of their bits in WebGPU.
fn usage<T: Copy + std::ops::BitOrAssign>(bits: u32, mut value: T, known: &[T], what: &str) -> Result<T, String> {
    if bits >> known.len() != 0 {
        return Err(format!("{what} 0x{bits:x} has a bit that this host does not know"));
    }
    for (place, flag) in known.iter().enumerate() {
        if bits & 1 << place != 0 {
            value |= *flag;
        }
    }
    Ok(value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn usages_keep_the_bits_of_webgpu() {
        use wgpu::BufferUsages as B;
        assert_eq!(buffer_usage(0x40 | 8), Ok(B::UNIFORM | B::COPY_DST));
        assert_eq!(buffer_usage(0x200 | 4), Ok(B::QUERY_RESOLVE | B::COPY_SRC));
        assert!(buffer_usage(0x400).is_err());
        assert_eq!(texture_usage(0x10 | 1), Ok(wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC));
        assert_eq!(stages(3), Ok(wgpu::ShaderStages::VERTEX_FRAGMENT));
        assert!(stages(8).is_err());
    }

    #[test]
    fn a_name_is_in_a_table_once() {
        let mut names: Vec<&str> = FORMATS.iter().map(|(name, _)| *name).collect();
        names.sort_unstable();
        let count = names.len();
        names.dedup();
        assert_eq!(names.len(), count);
    }

    #[test]
    fn limits_are_read_and_asked_for_by_the_same_names() {
        let mut limits = wgpu::Limits::default();
        assert!(set_limit(&mut limits, "maxBufferSize", 1024.0));
        assert!(!set_limit(&mut limits, "maxWishes", 3.0));
        assert_eq!(super::limits(&limits).iter().find(|(name, _)| *name == "maxBufferSize"), Some(&("maxBufferSize", 1024.0)));
    }
}
