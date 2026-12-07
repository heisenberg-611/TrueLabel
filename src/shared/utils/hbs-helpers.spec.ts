import { shortDisplayName } from './hbs-helpers';

describe('shortDisplayName', () => {
  it('returns the full name when within max length', () => {
    // Arrange
    const name = 'Alice Rahman';

    // Act
    const result = shortDisplayName(name);

    // Assert
    expect(result).toBe('Alice Rahman');
  });

  it('returns only the first name when full name exceeds max length', () => {
    // Arrange
    const name = 'Mohammad Abdullah Al-Mansur';

    // Act
    const result = shortDisplayName(name);

    // Assert
    expect(result).toBe('Mohammad');
  });

  it('skips leading honorific prefixes when extracting first name', () => {
    // Arrange
    const name = 'Dr. Sadia Islam Chowdhury';

    // Act
    const result = shortDisplayName(name);

    // Assert
    expect(result).toBe('Sadia');
  });

  it('handles single ultra-long word gracefully', () => {
    // Arrange
    const name = 'AlexandriaFeatherstone';

    // Act
    const result = shortDisplayName(name);

    // Assert
    expect(result).toBe('AlexandriaFeatherstone');
  });

  it('falls back to User on empty, whitespace, or nullish inputs', () => {
    expect(shortDisplayName(null)).toBe('User');
    expect(shortDisplayName(undefined)).toBe('User');
    expect(shortDisplayName('   ')).toBe('User');
  });
});
