type BrandIconProps = {
  size: number;
};

export default function BrandIcon({ size }: BrandIconProps) {
  return (
    <img
      src="/QuantLab_logo.jpg"
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      style={{
        display: 'block',
        flexShrink: 0,
        borderRadius: Math.round(size / 5),
        objectFit: 'contain',
      }}
    />
  );
}
