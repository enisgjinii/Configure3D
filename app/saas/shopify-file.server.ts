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
