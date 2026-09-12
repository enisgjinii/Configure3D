type ShopifyAdmin = {
  graphql: (
    query: string,
    options?: { variables?: Record<string, unknown> },
  ) => Promise<Response>;
};

export async function uploadGlbToShopify(input: {
  admin: ShopifyAdmin;
  filename: string;
  bytes: Uint8Array;
  alt?: string;
}) {
  const prepare = await input.admin.graphql(
    `#graphql
      mutation Configure3DStagedUploadServer($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets { url resourceUrl parameters { name value } }
          userErrors { field message }
        }
      }
    `,
    {
      variables: {
        input: [
          {
            filename: input.filename,
            mimeType: "model/gltf-binary",
            fileSize: String(input.bytes.byteLength),
            resource: "FILE",
            httpMethod: "POST",
          },
        ],
      },
    },
  );
  const prepared = await prepare.json();
  const staged = prepared.data?.stagedUploadsCreate;
  if (staged?.userErrors?.length) {
    throw new Error(
      staged.userErrors.map((e: { message: string }) => e.message).join("; "),
    );
  }
  const target = staged?.stagedTargets?.[0];
  if (!target?.url || !target?.resourceUrl) {
    throw new Error("Shopify returned no staged upload target.");
  }

  const body = new FormData();
  for (const parameter of target.parameters ?? []) {
    body.append(parameter.name, parameter.value);
  }
  body.append(
    "file",
    new Blob([input.bytes.slice().buffer as ArrayBuffer], {
      type: "model/gltf-binary",
    }),
    input.filename,
  );
  const upload = await fetch(target.url, { method: "POST", body });
  if (!upload.ok) {
    throw new Error(`Shopify staged upload failed (${upload.status}).`);
  }

  const create = await input.admin.graphql(
    `#graphql
      mutation Configure3DCreateOptimizedFile($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files {
            id
            fileStatus
            alt
            ... on GenericFile {
              url
              mimeType
              originalFileSize
              fileErrors { code message }
            }
          }
          userErrors { field message code }
        }
      }
    `,
    {
      variables: {
        files: [
          {
            contentType: "FILE",
            originalSource: target.resourceUrl,
            filename: input.filename,
            alt: input.alt ?? `Configure3D optimized GLB: ${input.filename}`,
          },
        ],
      },
    },
  );
  const created = await create.json();
  const result = created.data?.fileCreate;
  if (result?.userErrors?.length) {
    throw new Error(
      result.userErrors.map((e: { message: string }) => e.message).join("; "),
    );
  }
  const file = result?.files?.[0];
  if (!file?.id) throw new Error("Shopify returned no optimized file record.");
  return {
    id: String(file.id),
    status: String(file.fileStatus ?? "PROCESSING"),
    url: typeof file.url === "string" ? file.url : null,
    resourceUrl: String(target.resourceUrl),
    originalFileSize:
      file.originalFileSize == null ? null : Number(file.originalFileSize),
  };
}

export async function getShopifyGenericFile(input: {
  admin: ShopifyAdmin;
  fileId: string;
}) {
  const response = await input.admin.graphql(
    `#graphql
      query Configure3DOptimizedFileStatus($id: ID!) {
        node(id: $id) {
          ... on GenericFile {
            id
            fileStatus
            url
            originalFileSize
            fileErrors { code message }
          }
        }
      }
    `,
    { variables: { id: input.fileId } },
  );
  const payload = await response.json();
  return payload.data?.node ?? null;
}

export async function uploadImageToShopify(input: {
  admin: ShopifyAdmin;
  filename: string;
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  bytes: Uint8Array;
  alt?: string;
}) {
  const prepare = await input.admin.graphql(
    `#graphql
      mutation Configure3DStagedImageUpload($input: [StagedUploadInput!]!) {
        stagedUploadsCreate(input: $input) {
          stagedTargets { url resourceUrl parameters { name value } }
          userErrors { field message }
        }
      }
    `,
    {
      variables: {
        input: [
          {
            filename: input.filename,
            mimeType: input.mimeType,
            fileSize: String(input.bytes.byteLength),
            resource: "IMAGE",
            httpMethod: "POST",
          },
        ],
      },
    },
  );
  const prepared = await prepare.json();
  const staged = prepared.data?.stagedUploadsCreate;
  if (staged?.userErrors?.length) {
    throw new Error(
      staged.userErrors
        .map((error: { message: string }) => error.message)
        .join("; "),
    );
  }
  const target = staged?.stagedTargets?.[0];
  if (!target?.url || !target?.resourceUrl) {
    throw new Error("Shopify returned no image upload target.");
  }

  const body = new FormData();
  for (const parameter of target.parameters ?? []) {
    body.append(parameter.name, parameter.value);
  }
  body.append(
    "file",
    new Blob([input.bytes.slice().buffer as ArrayBuffer], {
      type: input.mimeType,
    }),
    input.filename,
  );
  const upload = await fetch(target.url, { method: "POST", body });
  if (!upload.ok) {
    throw new Error(`Shopify image upload failed (${upload.status}).`);
  }

  const create = await input.admin.graphql(
    `#graphql
      mutation Configure3DCreatePersonalizationImage($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files {
            id
            fileStatus
            alt
            ... on MediaImage {
              image { url width height }
              fileErrors { code message }
            }
          }
          userErrors { field message code }
        }
      }
    `,
    {
      variables: {
        files: [
          {
            contentType: "IMAGE",
            originalSource: target.resourceUrl,
            filename: input.filename,
            alt:
              input.alt ??
              `Configure3D personalization artwork: ${input.filename}`,
          },
        ],
      },
    },
  );
  const created = await create.json();
  const result = created.data?.fileCreate;
  if (result?.userErrors?.length) {
    throw new Error(
      result.userErrors
        .map((error: { message: string }) => error.message)
        .join("; "),
    );
  }
  const file = result?.files?.[0];
  if (!file?.id) throw new Error("Shopify returned no image file record.");

  let current = file;
  for (let attempt = 0; attempt < 8 && !current?.image?.url; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const status = await input.admin.graphql(
      `#graphql
        query Configure3DPersonalizationImageStatus($id: ID!) {
          node(id: $id) {
            ... on MediaImage {
              id
              fileStatus
              image { url width height }
              fileErrors { code message }
            }
          }
        }
      `,
      { variables: { id: file.id } },
    );
    const payload = await status.json();
    current = payload.data?.node ?? current;
    const errors = current?.fileErrors ?? [];
    if (errors.length) {
      throw new Error(
        errors.map((error: { message: string }) => error.message).join("; "),
      );
    }
  }
  if (!current?.image?.url) {
    throw new Error(
      "Shopify is still processing the artwork. Try uploading it again in a moment.",
    );
  }
  return {
    id: String(current.id ?? file.id),
    status: String(current.fileStatus ?? "READY"),
    url: String(current.image.url),
    width: Number(current.image.width ?? 0) || null,
    height: Number(current.image.height ?? 0) || null,
  };
}

export async function finalizeStagedImageToShopify(input: {
  admin: ShopifyAdmin;
  resourceUrl: string;
  filename: string;
  alt?: string;
}) {
  const create = await input.admin.graphql(
    `#graphql
      mutation Configure3DFinalizeStagedImage($files: [FileCreateInput!]!) {
        fileCreate(files: $files) {
          files {
            id
            fileStatus
            alt
            ... on MediaImage {
              image { url width height }
              fileErrors { code message }
            }
          }
          userErrors { field message code }
        }
      }
    `,
    {
      variables: {
        files: [
          {
            contentType: "IMAGE",
            originalSource: input.resourceUrl,
            filename: input.filename,
            alt: input.alt ?? `Configure3D customer artwork: ${input.filename}`,
          },
        ],
      },
    },
  );
  const created = await create.json();
  const result = created.data?.fileCreate;
  if (result?.userErrors?.length) {
    throw new Error(
      result.userErrors
        .map((error: { message: string }) => error.message)
        .join("; "),
    );
  }
  const file = result?.files?.[0];
  if (!file?.id)
    throw new Error("Shopify returned no customer artwork record.");

  let current = file;
  for (let attempt = 0; attempt < 8 && !current?.image?.url; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 400));
    const status = await input.admin.graphql(
      `#graphql
        query Configure3DCustomerArtworkStatus($id: ID!) {
          node(id: $id) {
            ... on MediaImage {
              id
              fileStatus
              image { url width height }
              fileErrors { code message }
            }
          }
        }
      `,
      { variables: { id: file.id } },
    );
    const payload = await status.json();
    current = payload.data?.node ?? current;
    const errors = current?.fileErrors ?? [];
    if (errors.length) {
      throw new Error(
        errors.map((error: { message: string }) => error.message).join("; "),
      );
    }
  }
  if (!current?.image?.url) {
    throw new Error(
      "Shopify is still processing the artwork. Try again shortly.",
    );
  }
  return {
    id: String(current.id ?? file.id),
    status: String(current.fileStatus ?? "READY"),
    url: String(current.image.url),
    width: Number(current.image.width ?? 0) || null,
    height: Number(current.image.height ?? 0) || null,
  };
}
