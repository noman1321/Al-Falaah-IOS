import { ApiError, NetworkError } from '../http';

describe('ApiError', () => {
  it('keeps the status, the short reason and the message', () => {
    const error = new ApiError(422, 'validation_error', 'Enter a time such as 05:30.');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ApiError');
    expect(error.status).toBe(422);
    expect(error.code).toBe('validation_error');
    expect(error.message).toBe('Enter a time such as 05:30.');
  });

  it('treats a message as technical unless it is marked as written for people', () => {
    expect(new ApiError(400, 'validation_error', 'x').hasReadableMessage).toBe(false);
    expect(new ApiError(400, 'validation_error', 'x', true).hasReadableMessage).toBe(true);
  });
});

describe('NetworkError', () => {
  it('has a message that can be shown', () => {
    const error = new NetworkError();
    expect(error.name).toBe('NetworkError');
    expect(error.message).toBe("The masjid's online service could not be reached.");
  });
});
